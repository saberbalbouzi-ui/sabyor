/* buildSpec: دالة نقية تُنتج مواصفة التوليد الكاملة {system, prompt, schema, meta}. لا fetch ولا بيئة ولا وقت ولا عشوائية ولا اعتماد على أي مزوّد:
   المواصفة قابلة للنسخ والتجربة خارج SABYOR (export)، وأي مزوّد (حقيقي أو محاكى موسوم) يستهلكها كما هي. */
import { stable, sha256 } from "./util.mjs";
import { DEFAULT_MANIFEST } from "./manifest.mjs";
import { validateProfile } from "./profile.mjs";
import GENERIC from "./profiles/generic.mjs";
import { normalizeInput } from "./input.mjs";
import { buildOutputSchema } from "./schema.mjs";
import { LAYER_VERSIONS, PROMPT_VERSION, layerPlatform, layerCapabilities, layerProfile, layerCustomer, layerStrategy, layerDesign, layerContent, layerOutput } from "./layers.mjs";

const DELIM = "\n\n=====\n\n";
export function buildSpec(rawInput, { profile = GENERIC, manifest = DEFAULT_MANIFEST, strategy = null } = {}) {
  const prof = validateProfile(profile, manifest), norm = normalizeInput(rawInput, manifest), schema = buildOutputSchema(manifest);
  const staticSystem = [layerPlatform(), layerCapabilities(manifest)].join(DELIM);
  const system = [staticSystem, layerProfile(prof)].join(DELIM);
  const prompt = [layerCustomer(norm.data, norm.availableFacts, norm.missingFacts), layerStrategy(strategy), layerDesign(norm.data), layerContent(norm.data, prof, norm.availableFacts), layerOutput()].filter(Boolean).join(DELIM);
  const fingerprint = sha256(stable({ promptVersion: PROMPT_VERSION, layers: LAYER_VERSIONS, staticSystem, schema }));
  const meta = {
    promptVersion: PROMPT_VERSION, layerVersions: { ...LAYER_VERSIONS }, fingerprint, profile: { id: prof.id, version: prof.version, ...(prof.parts ? { parts: prof.parts } : {}) }, manifest: { version: manifest.version, hash: manifest.hash },
    language: norm.data.language, inputHash: sha256(stable({ data: norm.data, available: norm.availableFacts })), specHash: sha256(stable({ system, prompt, schema })),
    builtBy: "architect-offline",
  };
  return { system, prompt, schema, meta };
}
