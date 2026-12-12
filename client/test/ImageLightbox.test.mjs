import assert from "node:assert/strict";
import test from "node:test";
import { closeImageLightboxOnBackdropClick, openImageLightboxFromClick } from "../src/renderer/imageLightboxInteraction.ts";

test("opens a lightbox when an image is clicked", () => {
  let opened = false;

  openImageLightboxFromClick({ stopPropagation() {} }, () => { opened = true; });

  assert.equal(opened, true);
});

test("opens a table thumbnail without propagating its click to the cell", () => {
  let opened = false;
  let propagated = false;

  openImageLightboxFromClick({ stopPropagation() { propagated = true; } }, () => { opened = true; }, true);

  assert.equal(opened, true);
  assert.equal(propagated, true);
});

test("closes the image lightbox when the backdrop is clicked", () => {
  const backdrop = {};
  let closed = false;
  let propagated = false;

  closeImageLightboxOnBackdropClick({ target: backdrop, currentTarget: backdrop, stopPropagation() { propagated = true; } }, () => { closed = true; }, true);

  assert.equal(closed, true);
  assert.equal(propagated, true);
});

test("keeps the image lightbox open when the image is clicked", () => {
  const backdrop = {};
  const image = {};
  let closed = false;

  closeImageLightboxOnBackdropClick({ target: image, currentTarget: backdrop, stopPropagation() {} }, () => { closed = true; });

  assert.equal(closed, false);
});
