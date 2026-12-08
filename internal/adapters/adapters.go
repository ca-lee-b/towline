// Package adapters translates Towline commands and events for supported agents.
package adapters

import (
	"context"
	"encoding/json"
	"fmt"
)

type object = map[string]any

type Command struct {
	ID        string          `json:"id"`
	Op        string          `json:"op"`
	Text      string          `json:"text"`
	TurnID    string          `json:"turnId"`
	RequestID json.RawMessage `json:"requestId"`
	Result    json.RawMessage `json:"result,omitempty"`
	Model     json.RawMessage `json:"model,omitempty"`
	Effort    json.RawMessage `json:"effort,omitempty"`
	From      int             `json:"from"`
}

// Frame is a decoded agent message or a stream read error.
type Frame struct {
	Raw json.RawMessage
	Err error
}

// Adapter is called serially by the Towline session.
type Adapter interface {
	Initialize() error
	Handle(Command) (any, error)
	Event(Frame) error
	Operations() []string
}

// IO connects an adapter to the process streams and the event journal.
type IO struct {
	Context     context.Context
	Stdin       *json.Encoder
	Frames      <-chan Frame
	AppendEvent func(json.RawMessage) error
	fatal       error
}

func (s *IO) write(v object) error {
	if err := s.Stdin.Encode(v); err != nil {
		s.fatal = err
		return err
	}
	return nil
}

// Err reports a protocol or stream failure that requires ending the session.
func (s *IO) Err() error {
	return s.fatal
}

// New returns the selected adapter and its process arguments. The caller
// connects the streams before invoking the adapter.
func New(name string, pipes *IO) (Adapter, []string, error) {
	switch name {
	case "claude":
		return newClaudeAdapter(pipes)
	case "codex":
		return newCodexAdapter(pipes)
	default:
		return nil, nil, fmt.Errorf("unknown agent %q (choose claude or codex)", name)
	}
}
