package adapters

import "testing"

func TestCodexRestoresThreadDefaultsAfterOverrides(t *testing.T) {
	model, effort := "default", "medium"
	override, high := "override", "high"
	s := codexAdapter{
		defaults: modelSettings{&model, &effort},
		applied:  modelSettings{&override, &high},
	}
	params := object{}
	s.addModelSettings(params)
	if params["model"] != model || params["effort"] != effort {
		t.Fatalf("expected original model and effort, got %v", params)
	}
}
