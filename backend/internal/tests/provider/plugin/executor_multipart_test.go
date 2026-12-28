package plugin_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"video-canvas/internal/provider"
	"video-canvas/internal/provider/plugin"
)

// multipartAssets 给上传测试提供实际 MIME 和展示文件名。
type multipartAssets struct {
	*fakeAssets
	mimeType, filename string
}

func (f multipartAssets) Open(ctx context.Context, userID, id uint64) (*provider.AssetFile, error) {
	file, err := f.fakeAssets.Open(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	file.Asset.MimeType, file.Asset.FileName = f.mimeType, f.filename
	return file, nil
}

// multipart 保留不同图片的 MIME 与文件名，旧素材缺少元数据时仍按通用文件上传。
func TestExecutorMultipartPreservesAssetMetadata(t *testing.T) {
	const code = `module.exports = {
  buildSubmitRequest: function(ctx) {
    return {method: "POST", path: "/run", multipart: {
      fields: {prompt: ctx.input.prompt}, parts: [{name: "image[]", fileRef: ctx.input.images[0]}]
    }};
  },
  parseSubmitResponse: function() {
    return {immediate: {status: "succeeded", outputs: [{type: "url", url: "https://cdn.example.com/a.png"}]}};
  }
};`
	for _, tc := range []struct {
		name, mimeType, filename, wantMIME, wantName string
	}{
		{"PNG", "image/png", "ref.png", "image/png", "ref.png"},
		{"JPEG", "image/jpeg", "ref.jpg", "image/jpeg", "ref.jpg"},
		{"WebP", "image/webp", "ref.webp", "image/webp", "ref.webp"},
		{"文件名含中文与引号", "image/png", `角色 "参考"\图.png`, "image/png", `角色 "参考"\图.png`},
		{"缺少 MIME 不按扩展名猜", "", "ref.png", "application/octet-stream", "ref.png"},
		{"缺少文件名", "image/png", "", "image/png", "upload"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			observed := make(chan [2]string, 1)
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if err := r.ParseMultipartForm(1 << 20); err != nil {
					http.Error(w, err.Error(), http.StatusBadRequest)
					return
				}
				defer func() {
					if err := r.MultipartForm.RemoveAll(); err != nil {
						t.Errorf("清理 multipart 临时文件失败：%v", err)
					}
				}()
				files := r.MultipartForm.File["image[]"]
				if len(files) != 1 {
					http.Error(w, "expected one image", http.StatusBadRequest)
					return
				}
				observed <- [2]string{files[0].Header.Get("Content-Type"), files[0].Filename}
				_, _ = w.Write([]byte(`{}`))
			}))
			defer srv.Close()
			exec := execWith(code, func(o *plugin.Options) {
				o.Assets = multipartAssets{fakeAssets: &fakeAssets{userID: 9, files: map[uint64][]byte{1: []byte("image")}}, mimeType: tc.mimeType, filename: tc.filename}
			})
			_, err := exec.Submit(context.Background(), imageSnap(srv.URL, code), provider.SubmitInput{
				Task: provider.TaskRef{ID: 1, UserID: 9}, Input: map[string]any{"prompt": "p", "images": []uint64{1}},
			})
			if err != nil {
				t.Fatal(err)
			}
			if got := <-observed; got != [2]string{tc.wantMIME, tc.wantName} {
				t.Fatalf("上传文件元数据不符：%v，期望 %s / %s", got, tc.wantMIME, tc.wantName)
			}
		})
	}
}
