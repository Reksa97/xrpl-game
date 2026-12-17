package xrplclient

import "testing"

func TestNewDoesNotConnect(t *testing.T) {
	client, err := New("wss://s.altnet.rippletest.net:51233")
	if client != nil || err == nil || err.Error() != "xrpl client is not wired" {
		t.Fatalf("client = %#v, err = %v", client, err)
	}
	if _, err := New(""); err == nil || err.Error() != "xrpl url is required" {
		t.Fatalf("empty url err = %v", err)
	}
}
