import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptedTerms } from "./terms";

test("el tilde de términos solo vale marcado", () => {
  assert.equal(acceptedTerms("on"), true);
  assert.equal(acceptedTerms("true"), true);
  assert.equal(acceptedTerms(null), false);
  assert.equal(acceptedTerms(""), false);
  assert.equal(acceptedTerms("off"), false);
});
