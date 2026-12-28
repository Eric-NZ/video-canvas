package plugin

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"

	"video-canvas/internal/provider"
	"video-canvas/internal/provider/pluginproto"
)

const maxImageJSONBytes = 64 << 20
const maxInlineImageBytes = 12 << 20
const maxInlineImages = 10

// maxImageFieldBytes 是交给插件的单个响应字段编码后的上限。上游可能在图片之外附带大块数据，插件用不到，
// 也放不进沙箱 1MB 的入参；按大小而不是字段名判断，上游以后再加别的大字段也能兼容。
const maxImageFieldBytes = 64 << 10

// imageDataKeys 是不论大小都不交给插件、不进追踪和日志的响应字段：base64 图片由宿主解码保存；
// encrypted_edit_state 是 OpenAI 供多轮改图续接的加密状态（随出图尺寸可达数 MB），和图片同等对待。
var imageDataKeys = []string{"b64_json", "encrypted_edit_state"}

type inlineImage struct {
	item map[string]any
	data []byte
	mime string
}

// imageJSONResponse 在进入插件和追踪之前解码并校验内联图片、去掉 base64。
// 图片先暂存在内存里，等插件解析成功后只保存被产物引用的（见 saveInlineImages），解析或校验失败不留素材。
func (o *operation) imageJSONResponse(resp *http.Response) (hookResponse, error) {
	o.inlineImages, o.savedImages = nil, nil
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxImageJSONBytes+1))
	if err != nil {
		return hookResponse{}, terminalErr("", "读取图片响应失败", redactError(err, o.red.str))
	}
	if len(raw) > maxImageJSONBytes {
		return hookResponse{}, terminalErr("", "图片响应超过大小上限", nil)
	}
	var body map[string]any
	if json.Unmarshal(raw, &body) != nil || body == nil {
		return hookResponse{}, terminalErr("", "图片响应不是有效 JSON", nil)
	}
	images, err := extractInlineImages(body)
	if err != nil {
		return hookResponse{}, err
	}
	for index, image := range images {
		image.item["asset_index"] = index
	}
	scrubImageData(body)
	dropOversizedFields(body)
	sanitized, err := json.Marshal(body)
	if err != nil {
		return hookResponse{}, terminalErr("", "处理图片响应失败", nil)
	}
	response := responseFromBytes(resp, sanitized, responseJSON)
	argument, err := json.Marshal(response)
	if err != nil || len(argument) > pluginproto.MaxPayloadBytes-4096 {
		return hookResponse{}, terminalErr("", "图片响应元数据超过大小上限", nil)
	}
	if len(images) > 0 && o.e.opts.Saver == nil {
		return hookResponse{}, terminalErr(codeHostMisconfigured, "宿主未配置生成素材存储", nil)
	}
	o.inlineImages = images
	return response, nil
}

// saveInlineImages 在统一结果通过校验后，保存 succeeded 产物引用的内联图片并补全素材信息；同一索引只保存一次。
// 用调用方的 ctx 而不是单次请求的时限：同步出图时请求时限可能已被生成耗尽。
func (o *operation) saveInlineImages(ctx context.Context, q *provider.QueryResult) error {
	if q == nil || q.Status != provider.StatusSucceeded {
		return nil
	}
	for i := range q.Outputs {
		out := &q.Outputs[i]
		if out.Type != provider.OutputAsset || out.AssetIndex == nil {
			continue
		}
		index := *out.AssetIndex
		if index < 0 || index >= len(o.inlineImages) {
			return pluginFault("asset 索引没有对应的图片响应")
		}
		saved, ok := o.savedImages[index]
		if !ok {
			image := o.inlineImages[index]
			asset, url, err := o.e.opts.Saver.SaveGenerated(ctx, provider.SaveGeneratedInput{
				UserID: o.task.UserID, TaskID: o.task.ID, Kind: o.modelKind(), MimeType: image.mime,
				Body: bytes.NewReader(image.data),
			})
			if err != nil {
				return terminalErr("", "保存生成图片失败", redactError(err, o.red.str))
			}
			saved = provider.Output{AssetID: asset.ID, AssetURL: url, MediaType: o.modelKind(), Mime: asset.MimeType, DurationMs: asset.DurationMs, Width: asset.Width, Height: asset.Height}
			if o.savedImages == nil {
				o.savedImages = map[int]provider.Output{}
			}
			o.savedImages[index] = saved
		}
		out.AssetIndex = nil
		out.AssetID, out.AssetURL = saved.AssetID, saved.AssetURL
		out.Mime, out.MediaType = saved.Mime, saved.MediaType
		out.DurationMs, out.Width, out.Height = saved.DurationMs, saved.Width, saved.Height
	}
	return nil
}

func extractInlineImages(body map[string]any) ([]inlineImage, error) {
	list, _ := body["data"].([]any)
	images := make([]inlineImage, 0)
	for _, value := range list {
		item, ok := value.(map[string]any)
		if !ok {
			continue
		}
		delete(item, "asset_index")
		if isImageURL(item["url"]) {
			continue
		}
		encoded, ok := item["b64_json"].(string)
		if !ok || encoded == "" {
			continue
		}
		if len(images) >= maxInlineImages || len(encoded) > base64.StdEncoding.EncodedLen(maxInlineImageBytes) {
			return nil, terminalErr("", "图片数量或大小超过上限", nil)
		}
		data, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil || len(data) == 0 || len(data) > maxInlineImageBytes {
			return nil, terminalErr("", "图片 base64 格式或大小不合法", nil)
		}
		mime := http.DetectContentType(data)
		if mime != "image/png" && mime != "image/jpeg" && mime != "image/webp" {
			return nil, terminalErr("", "图片格式不受支持", nil)
		}
		images = append(images, inlineImage{item: item, data: data, mime: mime})
	}
	return images, nil
}

// isImageURL 判断图片项的 url 是不是 http(s) 地址：是就用这个地址，不取同一项的 b64_json。
func isImageURL(value any) bool {
	url, _ := value.(string)
	url = strings.ToLower(url)
	return strings.HasPrefix(url, "http://") || strings.HasPrefix(url, "https://")
}

// scrubImageData 递归删掉 imageDataKeys 里的字段。
func scrubImageData(value any) {
	switch v := value.(type) {
	case map[string]any:
		for key, child := range v {
			if slices.Contains(imageDataKeys, key) {
				delete(v, key)
			} else {
				scrubImageData(child)
			}
		}
	case []any:
		for _, child := range v {
			scrubImageData(child)
		}
	}
}

// dropOversizedFields 删掉顶层、error 和 data[] 成员里过大的字段：图片已经取出，不能因为附带数据太大连图一起拒收。
// 插件要用的字段再大也保留，仍放不进入参的由调用方整单拒绝：
//   - error 的 code / type / message 决定错误分类，丢了就认不出审核拦截和余额不足（后者要告警）；
//   - 图片的 http(s) 地址是这张图唯一的引用（见 isImageURL），丢了会少一张图而任务仍是成功。
func dropOversizedFields(body map[string]any) {
	dropOversized(body, "data", "error")
	if failure, ok := body["error"].(map[string]any); ok {
		dropOversized(failure, "code", "type", "message")
	}
	list, _ := body["data"].([]any)
	for _, value := range list {
		item, ok := value.(map[string]any)
		if !ok {
			continue
		}
		if isImageURL(item["url"]) {
			dropOversized(item, "url")
		} else {
			dropOversized(item)
		}
	}
}

// dropOversized 删掉对象里编码后超过 maxImageFieldBytes 的字段，keep 列出的除外。
func dropOversized(object map[string]any, keep ...string) {
	for key, value := range object {
		if slices.Contains(keep, key) {
			continue
		}
		if raw, err := json.Marshal(value); err == nil && len(raw) > maxImageFieldBytes {
			delete(object, key)
		}
	}
}

// 非 2xx 的错误体也不得把内联图片送入日志或插件。
func scrubImageError(raw []byte) []byte {
	var body any
	if json.Unmarshal(raw, &body) != nil {
		// 纯文本、HTML 原样保留，classifyError 和默认规则要靠正文识别余额不足等；
		// 超过读取上限被截断的 JSON 解析不了，可能夹带图片数据，整段丢弃
		if slices.ContainsFunc(imageDataKeys, func(key string) bool { return bytes.Contains(raw, []byte(key)) }) {
			return nil
		}
		return raw
	}
	scrubImageData(body)
	sanitized, err := json.Marshal(body)
	if err != nil {
		return nil
	}
	return sanitized
}
