export { PostgresSearchIndex, searchIndex } from "./adapter";
export type {
  SearchDocumentInput,
  SearchIndex,
  SearchQueryInput,
  SearchQueryRow,
  VolatileFacetUpdate,
} from "./adapter";
export {
  rebuildAllProjections,
  syncProductFanOut,
  syncVariantById,
  syncVariantsBatch,
} from "./sync";
