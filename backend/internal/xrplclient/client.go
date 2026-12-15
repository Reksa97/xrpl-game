package xrplclient

import "fmt"

// New reports that no XRPL client is wired.
// go.mod used to require github.com/xyield/xrpl-go v0.4.1, which is not a published module version,
// and nothing in this repo called New.
func New(url string) (any, error) {
	if url == "" {
		return nil, fmt.Errorf("xrpl url is required")
	}
	return nil, fmt.Errorf("xrpl client is not wired")
}
