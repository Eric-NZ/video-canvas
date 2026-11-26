package h3format_test

import (
	"strings"
	"testing"

	"video-canvas/internal/h3format"
)

const sample = "subject_definitions:\n<Subject 1> is a cat in <Picture 1>.\n\nsummary:\n[reference generation] A cat.\n\nretention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - fur.\n\ndetailed_description:\n[Shot 1] The cat yawns.\n\noverall_soundscape:\nRoom tone.\n\nnon_diegetic_music:\nN/A"

func TestCheck(t *testing.T) {
	if err := h3format.Check(sample); err != nil {
		t.Fatal(err)
	}
	if err := h3format.Check(strings.Replace(sample, "summary:", "Summary:", 1)); err == nil || !strings.Contains(err.Error(), "summary") {
		t.Fatalf("缺段应报出段名：%v", err)
	}
	swapped := strings.NewReplacer("overall_soundscape:", "non_diegetic_music:", "non_diegetic_music:", "overall_soundscape:").Replace(sample)
	if err := h3format.Check(swapped); err == nil || !strings.Contains(err.Error(), "顺序") {
		t.Fatalf("顺序错应报错：%v", err)
	}
	// 段名必须在行首：正文里提到段名不算
	if h3format.Index("text mentions summary: here", "summary") != -1 {
		t.Fatal("行中的段名不算")
	}
}

func TestBody(t *testing.T) {
	if got := h3format.Body(sample, "subject_definitions"); got != "<Subject 1> is a cat in <Picture 1>." {
		t.Fatalf("got %q", got)
	}
	if got := h3format.Body(sample, "non_diegetic_music"); got != "N/A" {
		t.Fatalf("最后一段到全文末尾：%q", got)
	}
	if got := h3format.Body("summary: x", "retention_analysis"); got != "" {
		t.Fatalf("没有这段为空串：%q", got)
	}
}
