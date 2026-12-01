-- Seed the public project directory with projects contributed by the club community.
-- These are approved external repositories, so their metadata is curated here while
-- GitHub remains the source of truth for the repository links.
insert into public.projects (
  slug,
  title,
  summary,
  description,
  category,
  technologies,
  status,
  visibility,
  source,
  github_repository_id,
  repository_url,
  featured,
  display_order
)
values
  (
    'bullbridge',
    'BullBridge',
    'AI-powered Indian stock market intelligence and portfolio analytics mobile app for educational exploration.',
    'BullBridge is a cross-platform React Native and Expo application for Indian equity market intelligence. It combines live NSE and BSE market tracking, interactive TradingView charts, multi-model directional forecasts, and structured technical reasoning in a dark/light themed interface.',
    'fintech',
    array['React Native', 'Expo', 'Expo Router', 'TypeScript', 'Zustand', 'FastAPI', 'Yahoo Finance'],
    'active',
    'public',
    'approved_external',
    1201978195,
    'https://github.com/Tarun4201/BullBridge',
    false,
    100
  ),
  (
    'agentforge',
    'AgentForge',
    'AI agent marketplace prototype with intelligent intent routing for orchestrating multi-agent workflows.',
    'AgentForge is an enterprise-style AI agent marketplace prototype. It parses natural-language requests, routes them to capable agents, supports delegation and agent evolution, and provides company API-key management for multi-tenant workflows.',
    'developer-tools',
    array['React', 'TypeScript', 'Tailwind CSS', 'Vite', 'FastAPI', 'Python', 'Uvicorn', 'Pydantic', 'Supabase', 'PostgreSQL', 'Google Gemini API', 'SendGrid'],
    'active',
    'public',
    'approved_external',
    1183468132,
    'https://github.com/Hiteshsai007/agentforge',
    false,
    110
  ),
  (
    'dropout-signal',
    'Dropout Signal',
    'Fair, explainable early-warning pipeline for predicting student dropout risk and guiding interventions.',
    'Dropout Signal is an end-to-end machine-learning pipeline built around Databricks and the Medallion architecture. It combines feature engineering, calibrated XGBoost and logistic-regression models, intersectional fairness audits, SHAP explanations, and advisor-friendly intervention reasons.',
    'education',
    array['Python', 'Databricks', 'pandas', 'NumPy', 'scikit-learn', 'XGBoost', 'MLflow', 'SHAP', 'Unity Catalog', 'Flask'],
    'active',
    'public',
    'approved_external',
    1207664884,
    'https://github.com/Hiteshsai007/Dropout-Signal',
    false,
    120
  )
on conflict (slug) do update
set
  title = excluded.title,
  summary = excluded.summary,
  description = excluded.description,
  category = excluded.category,
  technologies = excluded.technologies,
  status = excluded.status,
  visibility = excluded.visibility,
  source = excluded.source,
  github_repository_id = excluded.github_repository_id,
  repository_url = excluded.repository_url,
  featured = excluded.featured,
  display_order = excluded.display_order;
