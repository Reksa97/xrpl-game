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

func TestMintRejectsAnEmptyBodyAndAnArray(t *testing.T) {
	for _, body := range []string{"", "[]"} {
		rec := post("/mint", body)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("body %q status = %d, want 400", body, rec.Code)
		}
	}

	// JSON null unmarshals into the request struct and is accepted, same as {}.
	rec := post("/mint", "null")
	if rec.Code != http.StatusOK {
		t.Fatalf("null status = %d, body = %s", rec.Code, rec.Body.String())
	}
}

func TestMintRejectsTheWrongMethod(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/mint", nil)
	rec := httptest.NewRecorder()
	newEngine().ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d", rec.Code)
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

func TestMintAndHatchIgnoreUnknownJSONFields(t *testing.T) {
	mint := post("/mint", `{"address":"rTest","payment_tx":"unchecked","extra":1}`)
	if mint.Code != http.StatusOK {
		t.Fatalf("mint status = %d, body = %s", mint.Code, mint.Body.String())
	}

	hatch := post("/hatch", `{"address":"rTest","nft_id":"nft-1","extra":1}`)
	if hatch.Code != http.StatusOK {
		t.Fatalf("hatch status = %d, body = %s", hatch.Code, hatch.Body.String())
	}
	var body HatchResponse
	if err := json.Unmarshal(hatch.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !regexp.MustCompile(`^[0-9a-f]{32}$`).MatchString(body.DNA) {
		t.Fatalf("dna = %q", body.DNA)
	}
}

func TestHatchRejectsAnEmptyBodyAnArrayAndTheWrongMethod(t *testing.T) {
	for _, body := range []string{"", "[]"} {
		rec := post("/hatch", body)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("body %q status = %d, want 400", body, rec.Code)
		}
	}

	rec := post("/hatch", "null")
	if rec.Code != http.StatusOK {
		t.Fatalf("null status = %d, body = %s", rec.Code, rec.Body.String())
	}

	req := httptest.NewRequest(http.MethodGet, "/hatch", nil)
	wrong := httptest.NewRecorder()
	newEngine().ServeHTTP(wrong, req)
	if wrong.Code != http.StatusNotFound {
		t.Fatalf("get status = %d", wrong.Code)
	}
}
