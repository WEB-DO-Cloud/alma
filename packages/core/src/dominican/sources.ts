type DominicanOfficialSource = {
  id: string;
  name: string;
  domain: string;
  home: string;
  covers: string;
};

const DOMINICAN_OFFICIAL_SOURCES: readonly DominicanOfficialSource[] = [
  {
    id: "dgii",
    name: "DGII",
    domain: "dgii.gov.do",
    home: "https://dgii.gov.do/",
    covers: "Taxes, ITBIS, ISR, NCF, e-CF, RNC, tax calendar, formats 606, 607 and 608",
  },
  {
    id: "tss",
    name: "TSS",
    domain: "tss.gob.do",
    home: "https://tss.gob.do/",
    covers: "Social security, SFS, AFP, SRL, salary caps, SUIR",
  },
  {
    id: "bcrd",
    name: "Banco Central",
    domain: "bancentral.gov.do",
    home: "https://www.bancentral.gov.do/",
    covers: "Reference exchange rates, monetary policy rate, CPI and inflation",
  },
  {
    id: "dgcp",
    name: "DGCP",
    domain: "dgcp.gob.do",
    home: "https://www.dgcp.gob.do/",
    covers: "Public procurement, Ley 340-06, RPE, Compras Dominicanas thresholds",
  },
  {
    id: "compras",
    name: "Compras Dominicanas",
    domain: "comprasdominicana.gob.do",
    home: "https://www.comprasdominicana.gob.do/",
    covers: "Public procurement notices and processes",
  },
  {
    id: "dgm",
    name: "DGM",
    domain: "migracion.gob.do",
    home: "https://www.migracion.gob.do/",
    covers: "Residence, permits and e-Ticket",
  },
  {
    id: "mitur",
    name: "MITUR",
    domain: "mitur.gob.do",
    home: "https://www.mitur.gob.do/",
    covers: "Tourism and CONFOTUR, Ley 158-01",
  },
  {
    id: "mt",
    name: "Ministerio de Trabajo",
    domain: "mt.gob.do",
    home: "https://mt.gob.do/",
    covers: "Labor Code, minimum wage, severance and regalía pascual",
  },
];

export const DOMINICAN_SOURCE_TOPICS = [
  "taxes",
  "social_security",
  "exchange_rates",
  "procurement",
  "immigration",
  "tourism",
  "labor",
  "general",
] as const;

type DominicanSourceTopic = (typeof DOMINICAN_SOURCE_TOPICS)[number];

const TOPIC_SOURCES: Record<DominicanSourceTopic, readonly string[]> = {
  taxes: ["dgii"],
  social_security: ["tss"],
  exchange_rates: ["bcrd"],
  procurement: ["dgcp", "compras"],
  immigration: ["dgm"],
  tourism: ["mitur"],
  labor: ["mt", "tss"],
  general: DOMINICAN_OFFICIAL_SOURCES.map((source) => source.id),
};

const TOPIC_HINTS: Array<{ topic: DominicanSourceTopic; words: readonly string[] }> = [
  {
    topic: "taxes",
    words: [
      "itbis",
      "isr",
      "ncf",
      "e-cf",
      "ecf",
      "rnc",
      "dgii",
      "606",
      "607",
      "608",
      "impuesto",
      "tax",
    ],
  },
  { topic: "social_security", words: ["tss", "sfs", "afp", "srl", "suir", "seguridad social"] },
  {
    topic: "exchange_rates",
    words: ["cambio", "dolar", "dólar", "exchange", "inflacion", "inflación", "ipc", "bcrd"],
  },
  { topic: "procurement", words: ["compras", "licitacion", "licitación", "dgcp", "340-06", "rpe"] },
  {
    topic: "immigration",
    words: ["migracion", "migración", "residencia", "e-ticket", "visa", "dgm"],
  },
  { topic: "tourism", words: ["turismo", "confotur", "mitur", "158-01"] },
  {
    topic: "labor",
    words: ["trabajo", "salario", "regalia", "regalía", "cesantia", "cesantía", "preaviso"],
  },
];

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function resolveDominicanTopic(topic: string | undefined, query?: string): DominicanSourceTopic {
  if (topic && (DOMINICAN_SOURCE_TOPICS as readonly string[]).includes(topic)) {
    return topic as DominicanSourceTopic;
  }
  const haystack = fold(`${topic ?? ""} ${query ?? ""}`);
  for (const hint of TOPIC_HINTS) {
    if (hint.words.some((word) => haystack.includes(fold(word)))) return hint.topic;
  }
  return "general";
}

type DominicanSourceRoute = {
  topic: DominicanSourceTopic;
  sources: DominicanOfficialSource[];
  searchQueries: string[];
  citation: string;
};

const CITATION =
  "Fetch the official pages before answering. Cite the URL and the date you retrieved it. Do not invent a current rate, cap, deadline or requirement.";

/** Route a regulated or time-sensitive Dominican question to official primary sources. */
export function routeDominicanSources(input: {
  topic?: string;
  query?: string;
}): DominicanSourceRoute {
  const topic = resolveDominicanTopic(input.topic, input.query);
  const ids = new Set(TOPIC_SOURCES[topic]);
  const sources = DOMINICAN_OFFICIAL_SOURCES.filter((source) => ids.has(source.id));
  const query = input.query?.trim();
  const searchQueries = sources.map((source) =>
    query ? `site:${source.domain} ${query}` : `site:${source.domain}`,
  );
  return { topic, sources, searchQueries, citation: CITATION };
}
