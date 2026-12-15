package xrplclient

import "testing"

func TestNewDoesNotConnect(t *testing.T) {
	client, err := New("wss://s.altnet.rippletest.net:51233")
	if err == nil || client != nil {
		t.Fatalf("client = %#v, err = %v", client, err)
	}
	if _, err := New(""); err == nil {
		t.Fatal("empty url should fail")
	}
}
