# application

Use case layer. `retrieval/` runs the RAG pipeline. `graph/` extracts entities and relations for GraphRAG.

| Folder | Status |
|---|---|
| `retrieval/` | **Active**. `ask_question.stream_ask` is the RAG pipeline. `attribute_sources.attribute` checks the finished answer against the excerpts. |
| `graph/` | **Active**. `extract_graph.extract_entities_relations` pulls entities and relations from a chunk. `is_graph_enabled` skips the `default` collection. |

See `retrieval/README.md` for the retrieval use case. Graph facts are stored through `infrastructure/vector/supabase/graph_repository.py` and added to the prompt at retrieval time.
