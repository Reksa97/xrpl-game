package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestMain(m *testing.M) {
	gin.SetMode(gin.TestMode)
	os.Exit(m.Run())
}

func post(path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	newEngine().ServeHTTP(rec, req)
	return rec
}

func TestMintRejectsInvalidJSON(t *testing.T) {
	rec := post("/mint", "{")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d", rec.Code)
	}
}

func TestMintAcceptsAnEmptyObjectWithoutSubmitting(t *testing.T) {
	rec := post("/mint", `{}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var body map[string]bool
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body["success"] {
		t.Fatalf("body = %s", rec.Body.String())
	}
}

func TestMintAcceptsPayloadWithoutSubmitting(t *testing.T) {
	rec := post("/mint", `{"address":"rTest","payment_tx":"unchecked"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var body map[string]bool
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body["success"] {
		t.Fatalf("body = %s", rec.Body.String())
	}
}

func TestHatchRejectsInvalidJSON(t *testing.T) {
	rec := post("/hatch", "{")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
}

func TestHatchAcceptsAnEmptyObject(t *testing.T) {
	rec := post("/hatch", `{}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var body HatchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !regexp.MustCompile(`^[0-9a-f]{32}$`).MatchString(body.DNA) {
		t.Fatalf("dna = %q", body.DNA)
	}
	if body.TxHash != "simulated_tx_hash" {
		t.Fatalf("tx hash = %q", body.TxHash)
	}
}

func TestHatchReturnsDNA(t *testing.T) {
	rec := post("/hatch", `{"address":"rTest","nft_id":"nft-1"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var body HatchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !regexp.MustCompile(`^[0-9a-f]{32}$`).MatchString(body.DNA) {
		t.Fatalf("dna = %q", body.DNA)
	}
	if body.TxHash != "simulated_tx_hash" {
		t.Fatalf("tx hash = %q", body.TxHash)
	}
}
