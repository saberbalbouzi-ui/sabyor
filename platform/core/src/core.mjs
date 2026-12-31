/* تجميع منظومة Platform Core من محوّلات مُحقنة: لا يقرأ البيئة ولا يتصل بشيء بنفسه. نقطة الدخول للخادم/العامل/الاختبارات.
   الإنتاج يحقن: pgState، supabaseStorage، kms خارجي، محلّل DNS حقيقي، مزوّد SSL حقيقي، محوّل نشر الدوال، محرّك قواعد العملاء. */
import { createHosting } from "./hosting.mjs";
import { createEdgePublisher, withEdge } from "./edge.mjs";
import { createRuntimeRegistry } from "./runtime.mjs";
import { staticRuntime } from "./runtimes/static.mjs";
import { serverlessRuntime } from "./runtimes/serverless.mjs";
import { databaseRuntime } from "./runtimes/database.mjs";
import { createVault } from "./vault.mjs";
import { loadKeyring } from "./kms.mjs";
import { createMetering } from "./metering.mjs";
import { createDomains } from "./domains.mjs";
import { createFunctionsEngine, localFunctionRunner } from "./functions.mjs";
import { createBackendServices } from "./services.mjs";
import { createPipeline } from "./pipeline.mjs";
import { createGateway } from "./gateway.mjs";
import { createJobs } from "./jobs.mjs";
import { createApi } from "./api.mjs";
import { createSiteEngine, createSiteRoutes } from "./siteengine/index.mjs";
import { createArchitectRoutes } from "./siteengine/describe-routes.mjs";
import { createWordPressRoutes } from "./wordpress/routes.mjs";
import { createSafeFetcher } from "./wordpress/url.mjs";
import { createServer } from "./server.mjs";
import { createMetrics, withMetrics } from "./ops/metrics.mjs";

export async function createPlatformCore({ state, storage, kms, auth, accounts, resolver, sslProvider, domainSecret, platformDomain = "sabyor.com", cnameTarget = "cname.sabyor.com", apiHosts = ["api.sabyor.com"], corsOrigins = [], routerAuth = null, edge = null,
  database = null, media = null, buildOpts = {}, functionsRunner = localFunctionRunner(), mediaUrl = "https://media.invalid/functions/v1/media-engine", jobOpts = {}, apiLimits = {}, siteOpts = {}, wordpressOpts = {}, now = () => Date.now() }) {
  const keys = await loadKeyring({ state, kms, now });
  const hostingBase = createHosting({ storage, now }), edgePublisher = edge ? createEdgePublisher({ storage, edge: edge.store, pointer: edge.pointer, keep: edge.keep, limits: edge.limits }) : null, hosting = edgePublisher ? withEdge(hostingBase, edgePublisher) : hostingBase, vault = createVault({ state, keyring: keys.keyring, activeKeyId: () => keys.activeKeyId, now }), metering = createMetering({ state, now });
  if (typeof database === "function") database = database({ state, vault, storage, metering });
  const domains = createDomains({ state, resolver, sslProvider, secret: domainSecret, platformDomain, cnameTarget, now });
  const functions = createFunctionsEngine({ state, deployer: functionsRunner.deployer, invoker: functionsRunner.invoker, vault, metering, now });
  const registry = createRuntimeRegistry(); registry.register(staticRuntime({ hosting })); registry.register(serverlessRuntime({ functions }));
  const services = createBackendServices({ database, mediaUrl });
  if (database) registry.register(databaseRuntime({ services, database }));
  const pipeline = createPipeline({ state, registry, vault, metering, domains, services, hosting, functions, media, buildOpts, now });
  const jobs = createJobs({ state, storage, pipeline, now, ...jobOpts });
  const siteEngine = createSiteEngine({ state, storage, jobs, now, ...siteOpts }), siteRoutes = createSiteRoutes({ engine: siteEngine, limits: siteOpts.routeLimits }), architectRoutes = createArchitectRoutes({ architect: siteEngine.architect, limits: siteOpts.architectLimits });
  const wpRoutes = createWordPressRoutes({ state, storage, jobs, now, fetcher: "fetcher" in wordpressOpts ? wordpressOpts.fetcher : createSafeFetcher(), limits: wordpressOpts.limits });
  const gateway = createGateway({ domains, functions, hosting });
  const metrics = createMetrics(), rawApi = createApi({ state, storage, hosting, jobs, siteRoutes, wpRoutes, architectRoutes, vault: vault.scoped("customer"), domains, metering, auth, accounts, limits: apiLimits, now });
  const api = withMetrics(rawApi, metrics);
  const server = createServer({ api, gateway, domains, metering, apiHosts, corsOrigins, now, routerAuth, metrics });
  return { state, storage, keys, hosting, edgePublisher, vault, metering, domains, functions, registry, services, pipeline, jobs, gateway, siteEngine, api, server, metrics };
}
