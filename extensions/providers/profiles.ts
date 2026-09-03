export interface ModelDescriptor { provider?: string; id?: string; api?: string; baseUrl?: string }
export interface LocalReasoningProfile {
  id: string; serverFamily: "omlx" | "llama.cpp" | "other"; api: string; modelPattern: RegExp;
  thinkingFormat?: string; chatTemplate?: string; reasoningField?: string;
  preserveActiveToolReasoning: true; completedTurnPolicy: "preserve" | "retire";
  validated: boolean; evidenceVersion: string; evidenceArtifact?: string;
}
export type ResolvedProfile =
  | { state: "validated"; profile: LocalReasoningProfile }
  | { state: "experimental"; profile: LocalReasoningProfile; warning: string }
  | { state: "unknown"; fallback: "preserve-thinking"; reason: string };

// Auto-selection is intentionally limited to the exact families, API and Qwen
// model class exercised by the checked-in serializer, quality and performance
// evidence. Unknown templates/models retain thinking.
export const PROFILES: LocalReasoningProfile[] = [
  { id: "omlx-qwen-openai-v1", serverFamily: "omlx", api: "openai-completions", modelPattern: /^qwen3(?:$|\.|[-_])/i, thinkingFormat: "reasoning_content", reasoningField: "reasoning_content", chatTemplate: "qwen3-enable_thinking", preserveActiveToolReasoning: true, completedTurnPolicy: "retire", validated: true, evidenceVersion: "2026-09-02-0.1.1", evidenceArtifact: "docs/context-management-v1/validation-results/2026-09-02-0.1.1-post-serializer/test-summary.md" },
  { id: "llamacpp-qwen-jinja-v1", serverFamily: "llama.cpp", api: "openai-completions", modelPattern: /^qwen3(?:$|\.|[-_])/i, chatTemplate: "qwen3-jinja", reasoningField: "reasoning_content", preserveActiveToolReasoning: true, completedTurnPolicy: "retire", validated: true, evidenceVersion: "2026-09-03-0.1.1", evidenceArtifact: "docs/context-management-v1/validation-results/2026-09-03-0.1.1-desktop-llama-r5-v4-context/final-release-audit.md" },
];

export function resolveProfile(model?: ModelDescriptor): ResolvedProfile {
  if (!model) return { state: "unknown", fallback: "preserve-thinking", reason: "No active model descriptor" };
  const server = `${model.provider ?? ""} ${model.baseUrl ?? ""}`.toLowerCase();
  const family = server.includes("omlx") ? "omlx" : server.includes("llama") ? "llama.cpp" : undefined;
  const profile = PROFILES.find(p => p.serverFamily === family && p.api === model.api && p.modelPattern.test(model.id ?? ""));
  if (!profile) {
    // A provider named after a machine rather than a server family (for example
    // "desktop" pointing at a llama.cpp box) used to fall through to `unknown`
    // with no signal at all, leaving thinking retirement silently off. When the
    // model class matches a validated profile and the endpoint is a private
    // local host, report `experimental` so operator logs show why the headline
    // mechanism is inactive; behaviour stays preserve-thinking.
    const host = (model.baseUrl ?? "").toLowerCase();
    const localHost = /\/\/(127\.0\.0\.1|localhost|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    const modelMatchesValidated = PROFILES.some(p => p.validated && p.api === model.api && p.modelPattern.test(model.id ?? ""));
    if (localHost && modelMatchesValidated) {
      return { state: "experimental", profile: PROFILES[PROFILES.length - 1], warning: `Local endpoint "${model.provider ?? host}" does not name a server family (expected "omlx" or "llama.cpp"); model ${model.id ?? "?"} matches a validated profile, so thinking is preserved. Set the provider name or baseUrl to include the family to enable retirement.` };
    }
    return { state: "unknown", fallback: "preserve-thinking", reason: "No matching validated local server/model/API/template profile" };
  }
  if (!profile.validated) return { state: "experimental", profile, warning: `Profile ${profile.id} lacks checked-in provider evidence; preserving thinking in auto mode` };
  return { state: "validated", profile };
}
