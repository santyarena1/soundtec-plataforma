import { crestronConnector } from "./connectors/crestron";
import { crestronWebConnector } from "./connectors/crestron-web";
import { hallResearchWebConnector } from "./connectors/hall-research-web";
import { catalogWebConnector } from "./connectors/catalog-web";
import { sonanceConnector } from "./connectors/sonance";
import { soundtubeConnector } from "./connectors/soundtube";
import type { ProductSourceConnector } from "./types";

const connectors = [
  crestronConnector,
  crestronWebConnector,
  sonanceConnector,
  soundtubeConnector,
  hallResearchWebConnector,
  catalogWebConnector,
] as const;

export function getConnector(slug: string): ProductSourceConnector | undefined {
  return connectors.find((connector) => connector.slug === slug);
}

export function listConnectors(): ProductSourceConnector[] {
  return [...connectors];
}
