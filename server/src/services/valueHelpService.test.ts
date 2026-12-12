import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import {
  assertFieldValueHelpCompatible,
  assertValueMatchesConfig,
  formatValueHelpQueryLabel,
} from "./valueHelpService.js";

test("formatValueHelpQueryLabel displays chosen denormalized fields rather than raw GUIDs", () => {
  const data = { id: "pwr-01", ability_code: "ABL-1", ability_name: "Flight" };
  assert.equal(formatValueHelpQueryLabel(data, "ability_name", null, "id", "6b1d32ed"), "Flight");
  assert.equal(formatValueHelpQueryLabel(data, "ability_name", "ability_code", "id", "6b1d32ed"), "Flight (ABL-1)");
  assert.equal(formatValueHelpQueryLabel({ id: "pwr-01" }, "ability_name", null, "id", "6b1d32ed"), "pwr-01");
  assert.equal(formatValueHelpQueryLabel({}, "ability_name", null, "id", "6b1d32ed"), "6b1d32ed");
});

test("assertFieldValueHelpCompatible enforces vhConfig for scalar fields and vhQuery for matching Relation fields", () => {
  const targetEntityId = new Types.ObjectId();
  const otherEntityId = new Types.ObjectId();

  assert.doesNotThrow(() =>
    assertFieldValueHelpCompatible(
      { type: "String", label: "State" },
      { name: "Indian States", type: "vhConfig", sourceEntityId: null },
    ),
  );

  assert.throws(
    () =>
      assertFieldValueHelpCompatible(
        { type: "Relation", label: "Powers", relationEntityId: targetEntityId.toString() },
        { name: "Indian States", type: "vhConfig", sourceEntityId: null },
      ),
    /can only be assigned to String, Number, or Email/,
  );

  assert.throws(
    () =>
      assertFieldValueHelpCompatible(
        { type: "String", label: "State" },
        { name: "Powers Lookup", type: "vhQuery", sourceEntityId: targetEntityId },
      ),
    /only works with Relation fields/,
  );

  assert.throws(
    () =>
      assertFieldValueHelpCompatible(
        { type: "Relation", label: "Powers", relationEntityId: otherEntityId.toString() },
        { name: "Powers Lookup", type: "vhQuery", sourceEntityId: targetEntityId },
      ),
    /must target the same entity/,
  );

  assert.doesNotThrow(() =>
    assertFieldValueHelpCompatible(
      { type: "Relation", label: "Powers", relationEntityId: targetEntityId.toString() },
      { name: "Powers Lookup", type: "vhQuery", sourceEntityId: targetEntityId },
    ),
  );
});

test("assertValueMatchesConfig validates String, Email, and Number values against VH Config options", () => {
  const states = [{ value: "MH", label: "Maharashtra" }, { value: "KA", label: "Karnataka" }];
  assert.doesNotThrow(() => assertValueMatchesConfig({ label: "State", type: "String" }, "MH", states));
  assert.throws(
    () => assertValueMatchesConfig({ label: "State", type: "String" }, "ZZ", states),
    /must match one of the configured Value Help options/,
  );

  const numbers = [{ value: "10" }, { value: "20" }];
  assert.doesNotThrow(() => assertValueMatchesConfig({ label: "Rank", type: "Number" }, 10, numbers));
  assert.throws(
    () => assertValueMatchesConfig({ label: "Rank", type: "Number" }, 30, numbers),
    /must match one of the configured Value Help options/,
  );
});
