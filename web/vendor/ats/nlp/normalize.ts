// Text normalization used for matching. Original text is never modified; these
// functions produce comparison keys only.

const LIGATURES: Record<string, string> = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };

// Display-safe cleanup applied to extracted text (keeps meaning, fixes typography).
export function cleanExtractedText(s: string) {
  return s
    .replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c])
    .replace(/ | | /g, ' ')
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/­/g, '');
}

export function foldQuotes(s: string) {
  return s.replace(/[‘’‚‛′]/g, "'").replace(/[“”„‟″]/g, '"').replace(/[‐-―−]/g, '-');
}

export function stripDiacritics(s: string) { return s.normalize('NFD').replace(/[̀-ͯ]/g, ''); }

// British -> American spellings (matching only). Applied to whole lowercase tokens.
export const BRITISH_AMERICAN = new Map(Object.entries({
  organisation: 'organization', organisations: 'organizations', organisational: 'organizational', organise: 'organize', organised: 'organized', organising: 'organizing',
  optimise: 'optimize', optimised: 'optimized', optimising: 'optimizing', optimisation: 'optimization', optimisations: 'optimizations',
  analyse: 'analyze', analysed: 'analyzed', analysing: 'analyzing', analyser: 'analyzer',
  behaviour: 'behavior', behavioural: 'behavioral', colour: 'color', colours: 'colors', favour: 'favor', honour: 'honor', labour: 'labor', neighbour: 'neighbor',
  centre: 'center', centres: 'centers', metre: 'meter', litre: 'liter', programme: 'program', programmes: 'programs', catalogue: 'catalog', dialogue: 'dialog',
  licence: 'license', defence: 'defense', offence: 'offense', practise: 'practice', practised: 'practiced',
  modelling: 'modeling', modelled: 'modeled', travelling: 'traveling', travelled: 'traveled', labelled: 'labeled', labelling: 'labeling', cancelled: 'canceled', cancelling: 'canceling',
  utilise: 'utilize', utilised: 'utilized', utilising: 'utilizing', utilisation: 'utilization', prioritise: 'prioritize', prioritised: 'prioritized', prioritisation: 'prioritization',
  standardise: 'standardize', standardised: 'standardized', standardisation: 'standardization', specialise: 'specialize', specialised: 'specialized', specialisation: 'specialization',
  visualise: 'visualize', visualisation: 'visualization', visualisations: 'visualizations', customise: 'customize', customised: 'customized', customisation: 'customization',
  digitise: 'digitize', digitisation: 'digitization', containerise: 'containerize', containerised: 'containerized', containerisation: 'containerization',
  virtualisation: 'virtualization', virtualised: 'virtualized', normalise: 'normalize', normalised: 'normalized', normalisation: 'normalization',
  synchronise: 'synchronize', synchronisation: 'synchronization', authorise: 'authorize', authorised: 'authorized', authorisation: 'authorization',
  recognise: 'recognize', recognised: 'recognized', summarise: 'summarize', minimise: 'minimize', minimised: 'minimized', maximise: 'maximize', maximised: 'maximized',
  monetise: 'monetize', monetisation: 'monetization', localise: 'localize', localisation: 'localization', initialise: 'initialize', serialise: 'serialize', serialisation: 'serialization',
  enrolment: 'enrollment', fulfil: 'fulfill', fulfilment: 'fulfillment', judgement: 'judgment', ageing: 'aging', grey: 'gray', cheque: 'check', tyre: 'tire',
  paediatric: 'pediatric', paediatrics: 'pediatrics', anaesthesia: 'anesthesia', haematology: 'hematology', oesophageal: 'esophageal', orthopaedic: 'orthopedic', gynaecology: 'gynecology',
}));

const KEEP_TRAILING_S = new Set(['analysis', 'business', 'access', 'process', 'success', 'class', 'gas', 'bias', 'status', 'focus', 'campus', 'consensus', 'corpus', 'census', 'thesis', 'basis', 'diagnosis', 'axis', 'chaos', 'ethos', 'kudos', 'news', 'series', 'species', 'physics', 'mathematics', 'statistics', 'economics', 'analytics', 'logistics', 'ethics', 'robotics', 'graphics', 'genomics', 'kinematics', 'dynamics', 'electronics', 'linguistics', 'mechanics', 'optics', 'metrics', 'ops', 'devops', 'mlops', 'finops', 'secops', 'gitops', 'aiops', 'dataops', 'sales', 'kubernetes', 'jenkins', 'postgres', 'redis', 'aws', 'gcs', 'ios', 'macos', 'tvos', 'watchos', 'chromeos', 'windows', 'express', 'pandas', 'sas', 'saas', 'paas', 'iaas', 'gis', 'hris', 'emr', 'ehr', 'dns', 'cms', 'crm', 'lms', 'pos', 'sms', 'oss', 'css', 'scss', 'sass', 'less', 'tls', 'ssl', 'js', 'ts', 'vs', 'cvs', 'svs', 'plus', 'us', 'atlas', 'hubspot', 'graphics', 'ads', 'teams', 'jobs', 'nodejs', 'nextjs', 'nestjs', 'vuejs', 'reactjs', 'angularjs', 'emberjs', 'threejs', 'd3js', 'socket.io', 'ics', 'hipaa', 'cpics', 'anaesthesiaics', 'lens', 'canvas', 'figma', 'sports', 'arts', 'humanities', 'aids', 'tensorflow']);

// Conservative noun singularization for comparison keys.
export function singular(w: string) {
  if (w.length <= 3 || KEEP_TRAILING_S.has(w) || /[^a-z]/.test(w)) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(ches|shes|xes|zes|sses)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !/(ss|us|is|os)$/.test(w)) return w.slice(0, -1);
  return w;
}

// Matching key for one token.
export function tokenKey(t: string) {
  // Acronym plurals: APIs, KPIs, SDKs, VMs -> api, kpi, sdk, vm
  if (/^[A-Z][A-Z0-9]+s$/.test(t) && !/^(AWS|SAAS|PAAS|IAAS|IOS|SAS|GCS|CSS|DNS|CMS|SMS|TLS|HRIS|EHRS|POS|OSS)$/.test(t.toUpperCase())) return t.slice(0, -1).toLowerCase();
  let k = stripDiacritics(foldQuotes(t)).toLowerCase();
  if (k.endsWith("'s")) k = k.slice(0, -2);
  k = k.replace(/'/g, '');
  if (k.length > 2 && k.includes('-') && !/^-|-$/.test(k)) k = k.replace(/-/g, '');
  const ba = BRITISH_AMERICAN.get(k);
  if (ba) k = ba;
  return singular(k);
}

export function normalizeWhitespace(s: string) { return s.replace(/[ \t]+/g, ' ').trim(); }
