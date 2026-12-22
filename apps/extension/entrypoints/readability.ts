/** Unlisted on-demand Readability extractor; injected only for explicit full captures. */
import { extractReadableArticle } from "../src/article-extraction.ts";

export default defineUnlistedScript(() => extractReadableArticle(document));
