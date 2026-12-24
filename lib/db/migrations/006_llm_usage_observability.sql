-- Additive observability columns for LLM usage (no PII).
alter table llm_usage add column if not exists model text;
alter table llm_usage add column if not exists ok boolean;
alter table llm_usage add column if not exists error text;
alter table llm_usage add column if not exists cost_usd numeric(10,6);
