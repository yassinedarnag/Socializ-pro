// Open-Source + Multiverse Advance Model Registry, Screenplay/Storyboard Builders & A/B Benchmark Scoring

export type ModelModality =
  | 'chat'
  | 'reasoning'
  | 'coding'
  | 'vision'
  | 'embedding'
  | 'rerank'
  | 'stt'
  | 'tts'
  | 'image'
  | 'video'
  | 'music'
  | 'decision'
  | 'safety'
  | 'document'
  | 'extraction'
  | 'diarization'
  | 'forecast'
  | '3d'
  | 'audio_fx'
  | 'vision_edit'
  | 'computer_use'
  | 'graph'
  | 'translation'
  | 'tabular'
  | 'edge_webgpu'
  | 'omni_realtime'
  | 'deep_research'
  | 'swarm_a2a'
  | 'memory'
  | 'nl2sql'
  | 'world_sim';

export interface OpenModelPreset {
  id: string;
  name: string;
  providerFamily: string;
  modality: ModelModality;
  license: string;
  openSource: boolean;
  recommendedRuntime: string;
  envVarHint: string;
  contextOrSpecs: string;
  notes: string;
}

export const MULTIVERSE_MODEL_CATALOG: OpenModelPreset[] = [
  // Open-Source Chat & Reasoning
  { id: 'llama3.3:70b', name: 'Llama 3.3 70B', providerFamily: 'Meta / Ollama / vLLM', modality: 'chat', license: 'Llama 3.3', openSource: true, recommendedRuntime: 'Ollama / vLLM / Groq', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '128k ctx', notes: 'Flagship open-weight general operator.' },
  { id: 'deepseek-r1:14b', name: 'DeepSeek-R1 Distill 14B', providerFamily: 'DeepSeek / Ollama / vLLM', modality: 'reasoning', license: 'MIT', openSource: true, recommendedRuntime: 'Ollama / vLLM', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '64k ctx', notes: 'Chain-of-thought CFO, audit, and strategy reasoning.' },
  { id: 'qwen2.5-coder:32b', name: 'Qwen 2.5 Coder 32B', providerFamily: 'Qwen / Ollama / vLLM', modality: 'coding', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Ollama / vLLM', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '128k ctx', notes: 'Open-weight code, SQL, and workflow synthesis.' },
  { id: 'mistral-small:24b', name: 'Mistral Small 24B', providerFamily: 'Mistral / Ollama', modality: 'chat', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Ollama / OpenRouter', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '32k ctx', notes: 'Fast multilingual EU enterprise assistant.' },
  { id: 'gemma3:12b', name: 'Gemma 3 12B', providerFamily: 'Google Open Weights', modality: 'vision', license: 'Gemma', openSource: true, recommendedRuntime: 'Ollama / LM Studio', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '128k ctx · multimodal', notes: 'Compact open-weight text + vision model.' },
  // Open-Source Vision OCR
  { id: 'llama3.2-vision:11b', name: 'Llama 3.2 Vision 11B', providerFamily: 'Meta / Ollama', modality: 'vision', license: 'Llama 3.2', openSource: true, recommendedRuntime: 'Ollama', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'Image → JSON OCR', notes: 'Local receipt, invoice, and contract extraction.' },
  { id: 'qwen2.5vl:7b', name: 'Qwen 2.5 VL 7B', providerFamily: 'Qwen / Ollama / vLLM', modality: 'vision', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Ollama / vLLM', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'Document OCR + tables', notes: 'Strong PDF table and invoice OCR.' },
  // Open-Source Embeddings & Rerankers
  { id: 'bge-m3', name: 'BGE-M3 Multilingual', providerFamily: 'BAAI / Ollama / TEI', modality: 'embedding', license: 'MIT', openSource: true, recommendedRuntime: 'Ollama / HuggingFace TEI', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '1024d · 100+ languages', notes: 'Dense + sparse multilingual RAG embeddings.' },
  { id: 'nomic-embed-text', name: 'Nomic Embed Text v1.5', providerFamily: 'Nomic / Ollama', modality: 'embedding', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Ollama', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '768d · 8k ctx', notes: 'Default fast local pgvector embedding model.' },
  { id: 'bge-reranker-v2-m3', name: 'BGE Reranker v2 M3', providerFamily: 'BAAI / TEI / vLLM', modality: 'rerank', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'TEI / Jina / Cohere compat', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'Cross-encoder', notes: 'High-precision RAG candidate reranking.' },
  // Open-Source Audio / Voice
  { id: 'whisper-large-v3-turbo', name: 'Whisper Large v3 Turbo', providerFamily: 'OpenAI Open Weights', modality: 'stt', license: 'MIT', openSource: true, recommendedRuntime: 'Faster-Whisper / Groq / LocalAI', envVarHint: 'WHISPER_BASE_URL', contextOrSpecs: '99 languages STT', notes: 'Fast meeting transcription and mic commands.' },
  { id: 'kokoro-82m', name: 'Kokoro-82M TTS', providerFamily: 'Hexgrad Open Weights', modality: 'tts', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Kokoro-FastAPI / LocalAI', envVarHint: 'TTS_BASE_URL', contextOrSpecs: '24kHz low-latency TTS', notes: 'Natural open-source voice synthesis.' },
  // Open-Source Image, Video & Music
  { id: 'FLUX.1-schnell', name: 'FLUX.1 [schnell]', providerFamily: 'Black Forest Labs', modality: 'image', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Together / ComfyUI / LocalAI', envVarHint: 'IMAGE_GEN_BASE_URL', contextOrSpecs: '1024px · 4 steps', notes: 'Fast commercial-friendly open image generation.' },
  { id: 'Wan2.1-T2V-14B', name: 'Wan 2.1 Text-to-Video', providerFamily: 'Alibaba Wanx Open Weights', modality: 'video', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'ComfyUI / vLLM-Omni / API', envVarHint: 'VIDEO_GEN_BASE_URL', contextOrSpecs: '480p–720p MP4', notes: 'Open-source short-form campaign video generation.' },
  { id: 'LTX-Video', name: 'LTX-Video 2B', providerFamily: 'Lightricks Open Weights', modality: 'video', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Diffusers / ComfyUI', envVarHint: 'VIDEO_GEN_BASE_URL', contextOrSpecs: 'Fast real-time T2V', notes: 'Lightweight self-hosted video clips.' },
  { id: 'ACE-Step-v1', name: 'ACE-Step v1 Music', providerFamily: 'ACE Studio Open Weights', modality: 'music', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'ACE-Step / LocalAI', envVarHint: 'MUSIC_GEN_BASE_URL', contextOrSpecs: 'Stereo soundtrack WAV/MP3', notes: 'Open-source background music & ad jingles.' },
  // Open-Source Safety, Document Layout, Extraction, Diarization & Time-Series Forecasting
  { id: 'llama-guard3:8b', name: 'Llama Guard 3 8B', providerFamily: 'Meta / Ollama / vLLM', modality: 'safety', license: 'Llama 3.1', openSource: true, recommendedRuntime: 'Ollama / vLLM', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'MLCommons safety', notes: 'Open-weight content moderation & policy firewall.' },
  { id: 'shieldgemma:2b', name: 'ShieldGemma 2B', providerFamily: 'Google Open Weights', modality: 'safety', license: 'Gemma', openSource: true, recommendedRuntime: 'Ollama / Transformers', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'Lightweight safety', notes: 'Fast toxicity, hate, and brand-safety classifier.' },
  { id: 'docling-ibm', name: 'Granite Docling', providerFamily: 'IBM / Open Source', modality: 'document', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Docling / FastAPI', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'PDF tables + layout', notes: 'Converts complex PDFs, slides & tables to clean Markdown.' },
  { id: 'paddleocr-vl', name: 'PaddleOCR-VL', providerFamily: 'PaddlePaddle Open Weights', modality: 'document', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'vLLM / Local Server', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'Multilingual OCR', notes: 'High-accuracy invoices, receipts & scanned forms.' },
  { id: 'nuextract-1.5', name: 'NuExtract 1.5', providerFamily: 'NuMind / Ollama / vLLM', modality: 'extraction', license: 'MIT', openSource: true, recommendedRuntime: 'Ollama / vLLM', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'Schema → JSON', notes: 'Dedicated zero-shot structured JSON extractor.' },
  { id: 'gliner-large-v2.1', name: 'GLiNER Large v2.1', providerFamily: 'Urchade Open Source', modality: 'extraction', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'ONNX / FastAPI', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'Zero-shot NER', notes: 'Extracts counterparties, dates, SKUs & PII locally.' },
  { id: 'pyannote-3.1', name: 'pyannote Diarization 3.1', providerFamily: 'pyannote Open Weights', modality: 'diarization', license: 'MIT', openSource: true, recommendedRuntime: 'WhisperX / FastAPI', envVarHint: 'WHISPER_BASE_URL', contextOrSpecs: 'Multi-speaker ID', notes: 'Separates speakers in board & sales call recordings.' },
  { id: 'chronos-2', name: 'Amazon Chronos-2', providerFamily: 'Amazon Science Open Weights', modality: 'forecast', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Python / FastAPI', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'Probabilistic TS', notes: 'Open-weight revenue, churn & demand forecasting.' },
  { id: 'timesfm-2.0', name: 'Google TimesFM 2.0', providerFamily: 'Google Research Open Weights', modality: 'forecast', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'JAX / PyTorch API', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: '500M TS foundation', notes: 'Zero-shot cashflow & KPI horizon forecasting.' },
  { id: 'qwen3-coder:30b', name: 'Qwen 3 Coder 30B-A3B', providerFamily: 'Qwen / Ollama / vLLM', modality: 'coding', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Ollama / vLLM', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'MoE · 256k ctx', notes: 'Fast sparse MoE coding, SQL & automation operator.' },
  // Open-Source 3D, Voice Cloning, Vision Edit, Computer Use, Graph, Translation & Tabular
  { id: 'hunyuan3d-2', name: 'Hunyuan3D-2', providerFamily: 'Tencent Open Weights', modality: '3d', license: 'Tencent Open', openSource: true, recommendedRuntime: 'ComfyUI / FastAPI', envVarHint: 'THREE_D_GEN_BASE_URL', contextOrSpecs: 'Text/Img → GLB/OBJ', notes: 'High-detail textured 3D assets for product & ads.' },
  { id: 'trellis-3d', name: 'Microsoft TRELLIS', providerFamily: 'Microsoft Open Weights', modality: '3d', license: 'MIT', openSource: true, recommendedRuntime: 'PyTorch / ComfyUI', envVarHint: 'THREE_D_GEN_BASE_URL', contextOrSpecs: 'SLAT 3D Gaussians', notes: 'Fast open-weight 3D mesh & spatial scene generation.' },
  { id: 'triposr', name: 'TripoSR', providerFamily: 'Stability AI / Tripo', modality: '3d', license: 'MIT', openSource: true, recommendedRuntime: 'Local GPU / FastAPI', envVarHint: 'THREE_D_GEN_BASE_URL', contextOrSpecs: '<1s single-image 3D', notes: 'Instant lightweight product preview meshes.' },
  { id: 'chatterbox-tts', name: 'Chatterbox Expressive TTS', providerFamily: 'Resemble AI Open Weights', modality: 'audio_fx', license: 'MIT', openSource: true, recommendedRuntime: 'FastAPI / LocalAI', envVarHint: 'TTS_BASE_URL', contextOrSpecs: 'Emotion + zero-shot', notes: 'Expressive brand voiceovers and ad narration.' },
  { id: 'f5-tts', name: 'F5-TTS Voice Cloning', providerFamily: 'SWivid Open Weights', modality: 'audio_fx', license: 'MIT', openSource: true, recommendedRuntime: 'F5-TTS Server / ComfyUI', envVarHint: 'TTS_BASE_URL', contextOrSpecs: 'Zero-shot clone', notes: 'Open-source voice dubbing & podcast mastering.' },
  { id: 'cosyvoice2-0.5b', name: 'CosyVoice 2 0.5B', providerFamily: 'FunAudioLLM Open Weights', modality: 'audio_fx', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'vLLM / FastAPI', envVarHint: 'TTS_BASE_URL', contextOrSpecs: 'Streaming S2S', notes: 'Low-latency multilingual expressive speech synthesis.' },
  { id: 'flux-kontext-dev', name: 'FLUX.1 Kontext [dev]', providerFamily: 'Black Forest Labs', modality: 'vision_edit', license: 'Open Weights', openSource: true, recommendedRuntime: 'ComfyUI / Diffusers', envVarHint: 'IMAGE_EDIT_BASE_URL', contextOrSpecs: 'Prompt img edit', notes: 'Edit product scenes, lighting & brand variations.' },
  { id: 'real-esrgan-x4', name: 'Real-ESRGAN x4', providerFamily: 'Tencent ARC Open Source', modality: 'vision_edit', license: 'BSD-3', openSource: true, recommendedRuntime: 'ONNX / ComfyUI', envVarHint: 'IMAGE_EDIT_BASE_URL', contextOrSpecs: '4K image upscale', notes: 'Crisp print & social asset super-resolution.' },
  { id: 'rmbg-2.0', name: 'BRIA RMBG 2.0', providerFamily: 'BRIA Open Weights', modality: 'vision_edit', license: 'Open Weights', openSource: true, recommendedRuntime: 'ONNX / FastAPI', envVarHint: 'IMAGE_EDIT_BASE_URL', contextOrSpecs: 'Cutout / alpha mask', notes: 'One-click product background removal.' },
  { id: 'ui-tars-1.5:7b', name: 'UI-TARS 1.5 7B', providerFamily: 'ByteDance Open Weights', modality: 'computer_use', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'vLLM / Ollama', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'GUI action agent', notes: 'Screen grounding and browser automation planner.' },
  { id: 'glirel-large', name: 'GLiREL Large', providerFamily: 'Open Source Relation Ext.', modality: 'graph', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'PyTorch / FastAPI', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'Zero-shot triples', notes: 'Extracts Knowledge Graph entity relations locally.' },
  { id: 'nllb-200-3.3b', name: 'Meta NLLB-200 3.3B', providerFamily: 'Meta Open Weights', modality: 'translation', license: 'CC-BY-NC / Open', openSource: true, recommendedRuntime: 'CTranslate2 / FastAPI', envVarHint: 'NLLB_BASE_URL', contextOrSpecs: '200 languages NMT', notes: 'Private offline enterprise batch translation.' },
  { id: 'translategemma:4b', name: 'TranslateGemma 4B', providerFamily: 'Google Open Weights', modality: 'translation', license: 'Gemma', openSource: true, recommendedRuntime: 'Ollama / LM Studio', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '55+ langs · local', notes: 'Fast local glossary-aware business translation.' },
  { id: 'tabpfn-v2', name: 'TabPFN v2', providerFamily: 'Prior Labs Open Weights', modality: 'tabular', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Python / FastAPI', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'Tabular foundation', notes: 'Zero-shot churn, pricing & CRM table prediction.' },
  // 2026–2027 Frontier Open-Source, Edge WebGPU, Omni & Deep Research
  { id: 'deepseek-v3.2', name: 'DeepSeek-V3.2', providerFamily: 'DeepSeek / vLLM / Ollama', modality: 'chat', license: 'MIT', openSource: true, recommendedRuntime: 'vLLM / Together / Ollama', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '128k · Sparse MoE', notes: '2027 flagship open-weight reasoning & tool-use generalist.' },
  { id: 'qwen3:235b-a22b', name: 'Qwen 3 235B-A22B', providerFamily: 'Qwen / vLLM / OpenRouter', modality: 'reasoning', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'vLLM / OpenRouter', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'MoE 22B active · thinking', notes: 'Hybrid thinking/non-thinking frontier enterprise reasoning.' },
  { id: 'llama4-maverick:17b', name: 'Llama 4 Maverick 17B-128E', providerFamily: 'Meta Open Weights', modality: 'vision', license: 'Llama 4', openSource: true, recommendedRuntime: 'vLLM / Ollama / Groq', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '1M ctx · native MM', notes: 'High-throughput native vision + text MoE operator.' },
  { id: 'devstral-small:24b', name: 'Mistral Devstral Small', providerFamily: 'Mistral / All Hands AI', modality: 'coding', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Ollama / vLLM', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '128k · SWE Agent', notes: 'Autonomous multi-file software engineering agent.' },
  { id: 'olmocr-7b', name: 'AllenAI olmOCR 7B', providerFamily: 'AllenAI Open Source', modality: 'document', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'vLLM / FastAPI', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'PDF → clean Markdown', notes: 'High-fidelity multi-column financial & legal PDF parsing.' },
  { id: 'hunyuan-video', name: 'HunyuanVideo 13B', providerFamily: 'Tencent Open Weights', modality: 'video', license: 'Open Weights', openSource: true, recommendedRuntime: 'ComfyUI / Diffusers', envVarHint: 'VIDEO_GEN_BASE_URL', contextOrSpecs: '720p cinema MP4', notes: 'Photoreal open-weight marketing & campaign video synthesis.' },
  { id: 'fish-speech-1.5', name: 'Fish Speech 1.5', providerFamily: 'Fish Audio Open Weights', modality: 'audio_fx', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Fish-Speech / FastAPI', envVarHint: 'TTS_BASE_URL', contextOrSpecs: 'Zero-shot multilingual', notes: 'Studio-grade open-source voice cloning & dubbing.' },
  { id: 'browser-use-agent', name: 'Browser-Use Open Agent', providerFamily: 'Browser-Use / Playwright OSS', modality: 'computer_use', license: 'MIT', openSource: true, recommendedRuntime: 'Playwright + LLM', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'DOM + vision actions', notes: 'Autonomous web workflow planning & audit scripts.' },
  { id: 'smollm2-1.7b-webgpu', name: 'SmolLM2 1.7B (WebGPU)', providerFamily: 'HuggingFace Transformers.js', modality: 'edge_webgpu', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Browser WebGPU / Ollama', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'Zero-server · on-device', notes: 'Runs private local triage directly on device GPU.' },
  { id: 'phi4-mini-webgpu', name: 'Phi-4 Mini 3.8B (WebGPU)', providerFamily: 'Microsoft / WebLLM', modality: 'edge_webgpu', license: 'MIT', openSource: true, recommendedRuntime: 'WebLLM / Ollama', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '128k · math & logic', notes: 'Fast compact reasoning for edge & offline nodes.' },
  { id: 'gemma-3n-e4b', name: 'Gemma 3n E4B', providerFamily: 'Google Open Weights', modality: 'edge_webgpu', license: 'Gemma', openSource: true, recommendedRuntime: 'Ollama / MediaPipe / WebGPU', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'Audio+Vision+Text edge', notes: '2027 multimodal mobile/edge efficiency model.' },
  { id: 'qwen2.5-omni-7b', name: 'Qwen 2.5 Omni 7B', providerFamily: 'Qwen / vLLM-Omni', modality: 'omni_realtime', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'vLLM-Omni / FastAPI', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'Text+Img+Audio+Speech', notes: 'End-to-end streaming multimodal thinker + talker.' },
  { id: 'deerflow-research', name: 'DeerFlow Deep Research', providerFamily: 'Open Source Multi-Agent', modality: 'deep_research', license: 'MIT', openSource: true, recommendedRuntime: 'LangGraph + Hybrid RAG', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Multi-hop + [cite]', notes: 'Decomposes topics into cited executive dossiers.' },
  { id: 'gpt-researcher-oss', name: 'GPT-Researcher OSS', providerFamily: 'Tavily / Open Source', modality: 'deep_research', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Python / Hybrid RAG', envVarHint: 'OPENAI_COMPAT_API_KEY', contextOrSpecs: 'Parallel web + KB', notes: 'Autonomous multi-source synthesis & board briefs.' },
  // 2028 Open-Source Swarm/A2A, Persistent Memory, NL2SQL & World Models
  { id: 'llama4-scout:109b', name: 'Llama 4 Scout 17B-16E', providerFamily: 'Meta Open Weights', modality: 'chat', license: 'Llama 4', openSource: true, recommendedRuntime: 'vLLM / Ollama / Groq', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '10M ctx · MoE', notes: 'Ultra-long-context open-weight archive & codebase reasoner.' },
  { id: 'smollm3:3b-webgpu', name: 'SmolLM3 3B Dual-Mode', providerFamily: 'HuggingFace Open Weights', modality: 'edge_webgpu', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'Browser WebGPU / Ollama', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: '128k · think/no-think', notes: '2028 compact multilingual reasoning on local CPU/WebGPU.' },
  { id: 'langgraph-a2a-swarm', name: 'A2A Multi-Agent Swarm', providerFamily: 'Google A2A / LangGraph OSS', modality: 'swarm_a2a', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'PostgreSQL + Active LLM', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Role handoff + critique', notes: 'Hierarchical CEO→Specialist delegation with critique loop.' },
  { id: 'mem0-letta-memory', name: 'Letta / Mem0 Episodic Engine', providerFamily: 'Mem0 / Letta Open Source', modality: 'memory', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'PostgreSQL + pgvector', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Salience decay recall', notes: 'Cross-session persistent agent preferences & episodic memory.' },
  { id: 'xiyan-sql:32b', name: 'XiYan-SQL / Qwen3-Coder SQL', providerFamily: 'Open-Weight NL2SQL', modality: 'nl2sql', license: 'Apache-2.0', openSource: true, recommendedRuntime: 'PostgreSQL Read-Only Sandbox', envVarHint: 'OLLAMA_BASE_URL', contextOrSpecs: 'CTE-isolated SELECT', notes: 'Safe natural-language-to-SQL analyst over live workspace tables.' },
  { id: 'microsoft-graphrag', name: 'GraphRAG Hybrid Community', providerFamily: 'Microsoft Open Source', modality: 'graph', license: 'MIT', openSource: true, recommendedRuntime: 'PostgreSQL + pgvector', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Vector + 2-hop graph', notes: 'Fuses semantic chunk similarity with org/client entity paths.' },
  { id: 'cosmos-predict2-world', name: 'NVIDIA Cosmos-Predict2 14B', providerFamily: 'NVIDIA Open World Weights', modality: 'world_sim', license: 'NVIDIA Open Model', openSource: true, recommendedRuntime: 'Self-Hosted GPU / ComfyUI', envVarHint: 'VIDEO_GEN_BASE_URL', contextOrSpecs: 'Physics-aware video/sim', notes: 'Open-weight physical & spatial world simulation frames.' },
  // Managed Gemini Standard / Free-Tier Compatible
  { id: 'gemini-helium', name: 'Gemini Helium', providerFamily: 'Gemini API (Server)', modality: 'chat', license: 'Managed', openSource: false, recommendedRuntime: 'GEMINI_API_KEY', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Multimodal + Tools', notes: 'Default balanced text, vision OCR, and tool-calling.' },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', providerFamily: 'Gemini API (Server)', modality: 'decision', license: 'Managed', openSource: false, recommendedRuntime: 'GEMINI_API_KEY', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Ultra-low latency', notes: 'Fast routing, scoring, and reranking.' },
  { id: 'gemini-embedding-2', name: 'Gemini Embedding 2', providerFamily: 'Gemini API (Server)', modality: 'embedding', license: 'Managed', openSource: false, recommendedRuntime: 'GEMINI_API_KEY', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Multimodal vectors', notes: 'Managed pgvector semantic embeddings.' },
  { id: 'gemini-3.5-transcribe', name: 'Gemini 3.5 Transcribe', providerFamily: 'Gemini API (v1beta)', modality: 'stt', license: 'Managed', openSource: false, recommendedRuntime: 'GEMINI_API_KEY', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Static audio STT', notes: 'Server-side meeting & voice note transcription.' },
  { id: 'gemini-3.8-flash-lite-tts', name: 'Gemini 3.8 Flash Lite TTS', providerFamily: 'Gemini API (v1beta)', modality: 'tts', license: 'Managed', openSource: false, recommendedRuntime: 'GEMINI_API_KEY', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: '24kHz WAV output', notes: 'Single-speaker executive briefing speech.' },
  { id: 'gemini-3.8-flash-tts', name: 'Gemini 3.8 Flash TTS', providerFamily: 'Gemini API (v1beta)', modality: 'tts', license: 'Managed', openSource: false, recommendedRuntime: 'GEMINI_API_KEY', envVarHint: 'GEMINI_API_KEY', contextOrSpecs: 'Dual-speaker podcast', notes: 'Two-host executive audio briefing & dialogue.' },
];

export interface PodcastLine {
  speaker: 'Alex' | 'Sam';
  text: string;
}

export function parsePodcastScript(raw: string): PodcastLine[] {
  const lines = String(raw || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: PodcastLine[] = [];
  for (const line of lines) {
    if (/^(alex|host\s*1|speaker\s*1)\s*:/i.test(line)) {
      parsed.push({ speaker: 'Alex', text: line.replace(/^(alex|host\s*1|speaker\s*1)\s*:\s*/i, '').trim() });
    } else if (/^(sam|host\s*2|speaker\s*2)\s*:/i.test(line)) {
      parsed.push({ speaker: 'Sam', text: line.replace(/^(sam|host\s*2|speaker\s*2)\s*:\s*/i, '').trim() });
    } else if (parsed.length > 0) {
      parsed[parsed.length - 1].text += ` ${line}`;
    } else {
      parsed.push({ speaker: 'Alex', text: line });
    }
  }
  return parsed.filter((p) => p.text.length > 0).slice(0, 12);
}

export interface BenchmarkDeltaSummary {
  baselinePct: number;
  candidatePct: number;
  deltaPct: number;
  recommendation: 'promote' | 'hold' | 'rollback';
  avgCandidateLatencyMs: number;
}

export function computeAbBenchmarkSummary(params: {
  baselineScores: number[];
  candidateScores: number[];
  candidateLatenciesMs: number[];
}): BenchmarkDeltaSummary {
  const avg = (arr: number[]) => (arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length);
  const baselinePct = Math.round(avg(params.baselineScores) * 10) / 10;
  const candidatePct = Math.round(avg(params.candidateScores) * 10) / 10;
  const deltaPct = Math.round((candidatePct - baselinePct) * 10) / 10;
  const recommendation: 'promote' | 'hold' | 'rollback' =
    deltaPct >= 2 ? 'promote' : deltaPct <= -2 ? 'rollback' : 'hold';
  return {
    baselinePct,
    candidatePct,
    deltaPct,
    recommendation,
    avgCandidateLatencyMs: Math.round(avg(params.candidateLatenciesMs)),
  };
}

// Strict safe arithmetic expression evaluator (recursive descent, zero eval/Function)
export function evaluateSafeArithmetic(rawExpr: string): { ok: true; value: number } | { ok: false; error: string } {
  const expr = String(rawExpr || '').replace(/[,$\s]/g, '').replace(/%/g, '*0.01');
  if (!expr) return { ok: false, error: 'Expression is empty.' };
  if (expr.length > 120 || /[^0-9.+\-*/()]/.test(expr)) {
    return { ok: false, error: 'Only numbers, +, -, *, /, %, and parentheses are permitted.' };
  }
  let pos = 0;

  const parseFactor = (): number => {
    if (expr[pos] === '+') {
      pos += 1;
      return parseFactor();
    }
    if (expr[pos] === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (expr[pos] === '(') {
      pos += 1;
      const val = parseExpr();
      if (expr[pos] !== ')') throw new Error('Unmatched parenthesis.');
      pos += 1;
      return val;
    }
    const start = pos;
    let dots = 0;
    while (pos < expr.length && (/[0-9]/.test(expr[pos]) || expr[pos] === '.')) {
      if (expr[pos] === '.') dots += 1;
      if (dots > 1) throw new Error('Invalid number.');
      pos += 1;
    }
    if (start === pos) throw new Error('Unexpected token.');
    return Number(expr.slice(start, pos));
  };

  const parseTerm = (): number => {
    let val = parseFactor();
    while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/')) {
      const op = expr[pos];
      pos += 1;
      const rhs = parseFactor();
      if (op === '/') {
        if (rhs === 0) throw new Error('Division by zero.');
        val /= rhs;
      } else {
        val *= rhs;
      }
    }
    return val;
  };

  const parseExpr = (): number => {
    let val = parseTerm();
    while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
      const op = expr[pos];
      pos += 1;
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  };

  try {
    const value = parseExpr();
    if (pos !== expr.length || !Number.isFinite(value)) {
      return { ok: false, error: 'Malformed arithmetic expression.' };
    }
    return { ok: true, value: Math.round(value * 10000) / 10000 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid expression.' };
  }
}

export interface MonthlyPoint {
  period: string; // YYYY-MM
  value: number;
}

export interface ForecastPoint {
  period: string;
  projected: number;
  low: number;
  high: number;
}

// Deterministic linear regression + residual std-dev confidence bands for financial time series
export function computeCashflowForecast(series: MonthlyPoint[], horizonMonths = 3): {
  slopePerMonth: number;
  trend: 'growing' | 'declining' | 'flat';
  residualStdDev: number;
  forecast: ForecastPoint[];
} {
  const safeHorizon = Math.max(1, Math.min(12, Math.round(horizonMonths)));
  const sorted = [...series].sort((a, b) => a.period.localeCompare(b.period));
  const n = sorted.length;
  if (n === 0) {
    return { slopePerMonth: 0, trend: 'flat', residualStdDev: 0, forecast: [] };
  }

  let slope = 0;
  let intercept = sorted[0].value;
  if (n >= 2) {
    const meanX = (n - 1) / 2;
    const meanY = sorted.reduce((acc, p) => acc + p.value, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i += 1) {
      const dx = i - meanX;
      num += dx * (sorted[i].value - meanY);
      den += dx * dx;
    }
    slope = den === 0 ? 0 : num / den;
    intercept = meanY - slope * meanX;
  }

  const residuals = sorted.map((p, i) => p.value - (intercept + slope * i));
  const variance = n > 1 ? residuals.reduce((acc, r) => acc + r * r, 0) / (n - 1) : Math.abs(sorted[0].value) * 0.1;
  const stdDev = n > 1 ? Math.sqrt(variance) : Math.abs(sorted[0].value) * 0.1;

  const [yrStr, moStr] = sorted[n - 1].period.split('-');
  const baseYear = Number(yrStr) || new Date().getUTCFullYear();
  const baseMonth = (Number(moStr) || new Date().getUTCMonth() + 1) - 1;

  const forecast: ForecastPoint[] = [];
  for (let h = 1; h <= safeHorizon; h += 1) {
    const d = new Date(Date.UTC(baseYear, baseMonth + h, 1));
    const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const projected = Math.round((intercept + slope * (n - 1 + h)) * 100) / 100;
    const margin = Math.round(stdDev * Math.sqrt(1 + h * 0.25) * 100) / 100;
    forecast.push({
      period,
      projected,
      low: Math.round((projected - margin) * 100) / 100,
      high: Math.round((projected + margin) * 100) / 100,
    });
  }

  const trend: 'growing' | 'declining' | 'flat' = slope > 50 ? 'growing' : slope < -50 ? 'declining' : 'flat';
  return {
    slopePerMonth: Math.round(slope * 100) / 100,
    trend,
    residualStdDev: Math.round(stdDev * 100) / 100,
    forecast,
  };
}

// Pairwise token Jaccard consensus agreement % across multiple AI model responses
export function computeConsensusAgreement(answers: string[]): {
  agreementPct: number;
  sharedTerms: string[];
} {
  const cleanTokens = (text: string) =>
    new Set(
      String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 4),
    );
  const sets = answers.map(cleanTokens).filter((s) => s.size > 0);
  if (sets.length < 2) {
    return { agreementPct: sets.length === 1 ? 100 : 0, sharedTerms: [] };
  }
  let pairSum = 0;
  let pairCount = 0;
  for (let i = 0; i < sets.length; i += 1) {
    for (let j = i + 1; j < sets.length; j += 1) {
      let inter = 0;
      for (const tok of sets[i]) {
        if (sets[j].has(tok)) inter += 1;
      }
      const union = sets[i].size + sets[j].size - inter;
      pairSum += union === 0 ? 0 : inter / union;
      pairCount += 1;
    }
  }
  const freq = new Map<string, number>();
  for (const s of sets) {
    for (const tok of s) freq.set(tok, (freq.get(tok) ?? 0) + 1);
  }
  const sharedTerms = Array.from(freq.entries())
    .filter(([, count]) => count === sets.length)
    .map(([tok]) => tok)
    .slice(0, 12);

  return {
    agreementPct: Math.round((pairSum / Math.max(1, pairCount)) * 100),
    sharedTerms,
  };
}

export interface DiarizedTurn {
  speaker: string;
  text: string;
  wordCount: number;
}

export interface SpeakerShare {
  speaker: string;
  turns: number;
  wordCount: number;
  sharePct: number;
}

// Deterministic multi-speaker diarization parser & speaking-time share analyzer
export function parseSpeakerDiarization(rawTranscript: string): {
  turns: DiarizedTurn[];
  speakers: SpeakerShare[];
  totalWords: number;
  estimatedMinutes: number;
} {
  const lines = String(rawTranscript || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const turns: DiarizedTurn[] = [];
  const labelRe = /^(?:\[\d{1,2}:\d{2}(?::\d{2})?\]\s*)?([A-Za-z][A-Za-z0-9 ._'-]{1,28})\s*:\s*(.+)$/;

  for (const line of lines) {
    const m = line.match(labelRe);
    if (m) {
      const speaker = m[1].trim();
      const text = m[2].trim();
      const wc = text.split(/\s+/).filter(Boolean).length;
      turns.push({ speaker, text, wordCount: wc });
    } else if (turns.length > 0) {
      const prev = turns[turns.length - 1];
      prev.text = `${prev.text} ${line}`;
      prev.wordCount = prev.text.split(/\s+/).filter(Boolean).length;
    } else {
      const wc = line.split(/\s+/).filter(Boolean).length;
      turns.push({ speaker: 'Speaker 1', text: line, wordCount: wc });
    }
  }

  const totalWords = turns.reduce((acc, t) => acc + t.wordCount, 0);
  const agg = new Map<string, { turns: number; wordCount: number }>();
  for (const t of turns) {
    const cur = agg.get(t.speaker) ?? { turns: 0, wordCount: 0 };
    cur.turns += 1;
    cur.wordCount += t.wordCount;
    agg.set(t.speaker, cur);
  }

  const speakers: SpeakerShare[] = Array.from(agg.entries())
    .map(([speaker, stats]) => ({
      speaker,
      turns: stats.turns,
      wordCount: stats.wordCount,
      sharePct: totalWords === 0 ? 0 : Math.round((stats.wordCount / totalWords) * 1000) / 10,
    }))
    .sort((a, b) => b.wordCount - a.wordCount);

  return {
    turns,
    speakers,
    totalWords,
    estimatedMinutes: Math.max(0.1, Math.round((totalWords / 140) * 10) / 10),
  };
}

// Deterministic regex NER entity extraction (emails, amounts, dates, phones, percentages, URLs)
export function extractDeterministicEntities(rawText: string): {
  emails: string[];
  urls: string[];
  amounts: string[];
  dates: string[];
  phones: string[];
  percentages: string[];
} {
  const text = String(rawText || '');
  const uniq = (matches: RegExpMatchArray | null) =>
    Array.from(new Set((matches ?? []).map((m) => m.trim()))).slice(0, 20);
  return {
    emails: uniq(text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g)),
    urls: uniq(text.match(/https?:\/\/[^\s)>,;"']+/g)),
    amounts: uniq(text.match(/(?:\$|€|£|MAD\s?|USD\s?|EUR\s?)\d[\d,]*(?:\.\d{1,2})?/gi)),
    dates: uniq(text.match(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi)),
    phones: uniq(text.match(/\+?\d[\d\s().-]{7,18}\d/g)),
    percentages: uniq(text.match(/\b\d+(?:\.\d+)?%/g)),
  };
}

export interface TabularColumnDiag {
  column: string;
  count: number;
  missingCount: number;
  missingPct: number;
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  outliers: Array<{ rowLabel: string; value: number; zScore: number }>;
}

// Pure statistical diagnostics & z-score anomaly detector for business tables
export function computeTabularDiagnostics(
  rows: Array<Record<string, unknown>>,
  labelKey = 'label',
): { rowCount: number; columns: TabularColumnDiag[]; totalAnomalies: number } {
  const rowCount = rows.length;
  if (rowCount === 0) {
    return { rowCount: 0, columns: [], totalAnomalies: 0 };
  }
  const allKeys = Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).filter((k) => k !== labelKey);
  const columns: TabularColumnDiag[] = [];
  let totalAnomalies = 0;

  for (const col of allKeys) {
    const nums: Array<{ label: string; val: number }> = [];
    let missingCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const raw = rows[i][col];
      if (raw === null || raw === undefined || raw === '') {
        missingCount += 1;
      } else if (typeof raw === 'number' && Number.isFinite(raw)) {
        nums.push({ label: String(rows[i][labelKey] ?? `Row ${i + 1}`), val: raw });
      }
    }
    if (nums.length === 0) continue;
    const mean = nums.reduce((acc, x) => acc + x.val, 0) / nums.length;
    const variance = nums.length > 1 ? nums.reduce((acc, x) => acc + (x.val - mean) ** 2, 0) / (nums.length - 1) : 0;
    const stdDev = Math.sqrt(variance);
    const min = Math.min(...nums.map((x) => x.val));
    const max = Math.max(...nums.map((x) => x.val));
    const outliers = stdDev > 0
      ? nums
          .map((x) => ({ rowLabel: x.label, value: Math.round(x.val * 100) / 100, zScore: Math.round(((x.val - mean) / stdDev) * 100) / 100 }))
          .filter((x) => Math.abs(x.zScore) >= 2)
          .slice(0, 8)
      : [];
    totalAnomalies += outliers.length;
    columns.push({
      column: col,
      count: nums.length,
      missingCount,
      missingPct: Math.round((missingCount / rowCount) * 1000) / 10,
      mean: Math.round(mean * 100) / 100,
      stdDev: Math.round(stdDev * 100) / 100,
      min: Math.round(min * 100) / 100,
      max: Math.round(max * 100) / 100,
      outliers,
    });
  }

  return { rowCount, columns, totalAnomalies };
}

// Compute degree centrality, hubs, and orphan nodes for workspace Knowledge Graphs
export function buildKnowledgeGraphMetrics(
  nodes: Array<{ id: string; label: string; type: string }>,
  edges: Array<{ source: string; target: string }>,
): {
  nodeCount: number;
  edgeCount: number;
  hubs: Array<{ id: string; label: string; type: string; degree: number }>;
  orphanIds: string[];
} {
  const degrees = new Map<string, number>();
  for (const n of nodes) degrees.set(n.id, 0);
  for (const e of edges) {
    if (degrees.has(e.source)) degrees.set(e.source, (degrees.get(e.source) ?? 0) + 1);
    if (degrees.has(e.target)) degrees.set(e.target, (degrees.get(e.target) ?? 0) + 1);
  }
  const scored = nodes.map((n) => ({
    id: n.id,
    label: n.label,
    type: n.type,
    degree: degrees.get(n.id) ?? 0,
  }));
  const hubs = [...scored].sort((a, b) => b.degree - a.degree).slice(0, 6);
  const orphanIds = scored.filter((n) => n.degree === 0).map((n) => n.id);
  return {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    hubs,
    orphanIds,
  };
}

// 2027 Self-Hosted Open-Source Hardware & VRAM Sizing Estimator
export function estimateOpenSourceHardware(params: {
  paramsBillion: number;
  quantization: 'q4_k_m' | 'fp8' | 'fp16';
  contextLength: number;
}): {
  weightsGb: number;
  kvCacheGb: number;
  totalVramGb: number;
  recommendedTier: string;
  estimatedTokPerSec: string;
} {
  const b = Math.max(0.5, Math.min(405, Number(params.paramsBillion) || 7));
  const ctx = Math.max(2048, Math.min(262144, Number(params.contextLength) || 32768));
  const bytesPerParam = params.quantization === 'fp16' ? 2.0 : params.quantization === 'fp8' ? 1.05 : 0.62;
  const weightsGb = Math.round(b * bytesPerParam * 10) / 10;
  // Approximate KV cache scaling for GQA modern 2027 architectures
  const kvCacheGb = Math.round((ctx / 1000) * (0.04 + b * 0.008) * 10) / 10;
  const totalVramGb = Math.round((weightsGb + kvCacheGb + 1.2) * 10) / 10;

  let recommendedTier = 'Multi-GPU H100 / H200 Cluster (vLLM Tensor Parallel)';
  let estimatedTokPerSec = '35–75 tok/s';
  if (totalVramGb <= 7.5) {
    recommendedTier = 'Edge / Browser WebGPU / Apple Silicon 8–16GB';
    estimatedTokPerSec = '45–110 tok/s';
  } else if (totalVramGb <= 23) {
    recommendedTier = 'Single 24GB GPU (RTX 4090 / L4 · Ollama / vLLM)';
    estimatedTokPerSec = '55–130 tok/s';
  } else if (totalVramGb <= 47) {
    recommendedTier = 'Single 48GB GPU (RTX 6000 Ada / L40S · vLLM)';
    estimatedTokPerSec = '40–90 tok/s';
  } else if (totalVramGb <= 79) {
    recommendedTier = 'Single 80GB A100 / H100 (vLLM FP8)';
    estimatedTokPerSec = '45–95 tok/s';
  }

  return {
    weightsGb,
    kvCacheGb,
    totalVramGb,
    recommendedTier,
    estimatedTokPerSec,
  };
}

// Sovereign Self-Hosted Open-Source AI Docker Compose Generator (zero secrets hardcoded)
export function generateSovereignComposeStack(tier: 'edge_8gb' | 'workstation_24gb' | 'enterprise_80gb'): {
  tier: string;
  services: string[];
  yaml: string;
  envSnippet: string;
} {
  const modelMap = {
    edge_8gb: { chat: 'gemma3:4b', embed: 'nomic-embed-text', vllm: false, media: false },
    workstation_24gb: { chat: 'deepseek-r1:14b', embed: 'bge-m3', vllm: false, media: true },
    enterprise_80gb: { chat: 'qwen3:32b', embed: 'bge-m3', vllm: true, media: true },
  }[tier];

  const services = ['ollama', 'faster-whisper', 'kokoro-tts', 'docling'];
  if (modelMap.media) services.push('comfyui-flux-kontext');
  if (modelMap.vllm) services.push('vllm-openai');

  const yamlLines = [
    '# MULTIVERSE ADVANCE — 2027 Sovereign Open-Source AI Stack',
    `# Profile: ${tier.toUpperCase()} (${modelMap.chat} + ${modelMap.embed})`,
    'services:',
    '  ollama:',
    '    image: ollama/ollama:latest',
    '    ports: ["11434:11434"]',
    '    volumes: ["ollama_data:/root/.ollama"]',
    '    restart: unless-stopped',
    '',
    '  faster-whisper:',
    '    image: fedirz/faster-whisper-server:latest-cpu',
    '    ports: ["8001:8000"]',
    '    environment:',
    '      - WHISPER__MODEL=Systran/faster-whisper-large-v3-turbo',
    '    restart: unless-stopped',
    '',
    '  kokoro-tts:',
    '    image: ghcr.io/remsky/kokoro-fastapi-cpu:latest',
    '    ports: ["8880:8880"]',
    '    restart: unless-stopped',
    '',
    '  docling:',
    '    image: quay.io/docling-project/docling-serve:latest',
    '    ports: ["5001:5001"]',
    '    restart: unless-stopped',
  ];

  if (modelMap.media) {
    yamlLines.push(
      '',
      '  comfyui-flux-kontext:',
      '    image: yanwk/comfyui-boot:cu124-slim',
      '    ports: ["8188:8188"]',
      '    volumes: ["comfy_models:/root/ComfyUI/models"]',
      '    deploy:',
      '      resources:',
      '        reservations:',
      '          devices: [{ driver: nvidia, count: 1, capabilities: [gpu] }]',
    );
  }
  if (modelMap.vllm) {
    yamlLines.push(
      '',
      '  vllm-openai:',
      '    image: vllm/vllm-openai:latest',
      '    ports: ["8000:8000"]',
      `    command: ["--model", "Qwen/Qwen3-32B-FP8", "--enable-auto-tool-choice", "--tool-call-parser", "hermes"]`,
      '    deploy:',
      '      resources:',
      '        reservations:',
      '          devices: [{ driver: nvidia, count: 1, capabilities: [gpu] }]',
    );
  }

  yamlLines.push('', 'volumes:', '  ollama_data:');
  if (modelMap.media) yamlLines.push('  comfy_models:');

  const envSnippet = [
    '# Configure these on your MULTIVERSE ADVANCE server:',
    'OLLAMA_BASE_URL=http://127.0.0.1:11434',
    'WHISPER_BASE_URL=http://127.0.0.1:8001/v1',
    'TTS_BASE_URL=http://127.0.0.1:8880/v1',
    ...(modelMap.media ? ['IMAGE_GEN_BASE_URL=http://127.0.0.1:8188/v1', 'IMAGE_EDIT_BASE_URL=http://127.0.0.1:8188/v1'] : []),
  ].join('\n');

  return { tier, services, yaml: yamlLines.join('\n'), envSnippet };
}

