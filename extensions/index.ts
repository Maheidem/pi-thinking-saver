/**
 * Pi composition root for Context Management v1.
 *
 * Wiring only: build the host-free application service, hand it to the Pi
 * adapter. No behaviour and no host registrations live here.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createContextManagement } from "./application.ts";
import { registerContextManagement } from "./adapter.ts";

export default function thinkingSaver(pi: ExtensionAPI): void {
  registerContextManagement(pi, createContextManagement());
}
