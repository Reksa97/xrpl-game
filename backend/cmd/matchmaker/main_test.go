package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestMain(m *testing.M) {
	gin.SetMode(gin.TestMode)
	os.Exit(m.Run())
}

func TestMatchRejectsAnEmptyBody(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/match", strings.NewReader(""))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	newEngine().ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
}

func TestMatchRejectsInvalidJSON(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/match", strings.NewReader("{"))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	newEngine().ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
}

func TestMatchKeepsBaseRewardForAnEmptyObject(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/match", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	newEngine().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var result MatchResult
	if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Reward != 10 {
		t.Fatalf("reward = %d", result.Reward)
	}
}

func TestMatchRejectsAnArrayAndTheWrongMethod(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/match", strings.NewReader(`[]`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	newEngine().ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("array status = %d", rec.Code)
	}

	wrong := httptest.NewRequest(http.MethodGet, "/match", nil)
	wrongRec := httptest.NewRecorder()
	newEngine().ServeHTTP(wrongRec, wrong)
	if wrongRec.Code != http.StatusNotFound {
		t.Fatalf("get status = %d", wrongRec.Code)
	}

	nullReq := httptest.NewRequest(http.MethodPost, "/match", strings.NewReader("null"))
	nullReq.Header.Set("Content-Type", "application/json")
	nullRec := httptest.NewRecorder()
	newEngine().ServeHTTP(nullRec, nullReq)
	if nullRec.Code != http.StatusOK {
		t.Fatalf("null status = %d, body = %s", nullRec.Code, nullRec.Body.String())
	}
	var result MatchResult
	if err := json.Unmarshal(nullRec.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Reward != 10 {
		t.Fatalf("null reward = %d", result.Reward)
	}
}

func TestMatchReturnsBothOutcomesAtTheBaseReward(t *testing.T) {
	wins := 0
	losses := 0
	for i := 0; i < 64; i++ {
		req := httptest.NewRequest(http.MethodPost, "/match", strings.NewReader(`{"address":"rTest","pet_id":"pet-1"}`))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		newEngine().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d", rec.Code)
		}
		var result MatchResult
		if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if result.Reward != 10 {
			t.Fatalf("reward = %d", result.Reward)
		}
		if result.Victory {
			wins++
		} else {
			losses++
		}
	}
	if wins == 0 || losses == 0 {
		t.Fatalf("wins = %d, losses = %d", wins, losses)
	}
}

func TestMatchIgnoresUnknownJSONFields(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/match", strings.NewReader(`{"address":"rTest","pet_id":"pet-1","extra":true}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	newEngine().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var result MatchResult
	if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Reward != 10 {
		t.Fatalf("reward = %d", result.Reward)
	}
}

func TestMatchReturnsBaseReward(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/match", strings.NewReader(`{"address":"rTest","pet_id":"pet-1"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	newEngine().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var result MatchResult
	if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Reward != 10 {
		t.Fatalf("reward = %d", result.Reward)
	}
}
