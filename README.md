# DarkGPT KeyHub

Passerelle API auto-hébergée pour plusieurs fournisseurs compatibles avec le format OpenAI Chat Completions.

## Ce que fait ce projet
- Conserve les clés des fournisseurs sur ton serveur, chiffrées avec AES-256-GCM.
- Crée des clés client DarkGPT (`dgh_...`), stockées sous forme de hash SHA-256.
- Permet d'ajouter plusieurs fournisseurs OpenAI-compatibles (Groq, OpenAI, OpenRouter, DeepSeek, Mistral, Together, etc., selon leur compatibilité et leur URL).
- Expose `POST /v1/chat/completions`, `GET /v1/models` et `GET /health`.
- Transmet les réponses en streaming lorsque le fournisseur le prend en charge.

Ce n'est pas un modèle IA : c'est une passerelle qui relaie les requêtes vers les fournisseurs configurés. Les utilisateurs finaux utilisent une clé DarkGPT, jamais la clé fournisseur.

## Installation (Node.js 20+)
1. Décompresse le ZIP sur ton VPS.
2. Copie `.env.example` vers `.env`.
3. Génère des secrets forts :
   - `openssl rand -hex 32` pour `ENCRYPTION_KEY` (64 caractères hex).
   - `openssl rand -base64 48` pour `ADMIN_TOKEN`.
4. Insère ces valeurs dans `.env`. Ne les partage jamais.
5. Installe et démarre :
   ```bash
   npm install
   npm start
   ```
6. Ouvre `http://IP_DU_VPS:3000`, saisis `ADMIN_TOKEN` dans le tableau de bord.
7. Ajoute un fournisseur. Exemple Groq :
   - ID : `groq`
   - URL de base : `https://api.groq.com/openai/v1`
   - Clé API : ta clé Groq
   - Modèles : `llama-3.3-70b-versatile`
8. Crée une clé client DarkGPT et copie-la immédiatement. Elle ne peut pas être récupérée ensuite.

## Appel API
```bash
curl https://TON-DOMAINE/v1/chat/completions \\
  -H "Authorization: Bearer dgh_TA_CLE_CLIENT" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "groq/llama-3.3-70b-versatile",
    "messages": [{"role":"user","content":"Bonjour !"}]
  }'
```

Liste des modèles :
```bash
curl https://TON-DOMAINE/v1/models -H "Authorization: Bearer dgh_TA_CLE_CLIENT"
```

## Ajouter un autre fournisseur
Depuis le tableau de bord, renseigne un ID unique, l'URL de base (sans `/chat/completions`), la clé API et la liste des modèles. Le fournisseur doit accepter le format `POST {baseUrl}/chat/completions` avec `Authorization: Bearer ...`.

Exemples d'URL de base (à vérifier selon le fournisseur et ton compte) :
- Groq : `https://api.groq.com/openai/v1`
- OpenAI : `https://api.openai.com/v1`
- OpenRouter : `https://openrouter.ai/api/v1`
- DeepSeek : `https://api.deepseek.com/v1`
- Together : `https://api.together.xyz/v1`
- Mistral : `https://api.mistral.ai/v1`

Les API qui n'acceptent pas le format OpenAI Chat Completions (ou exigent des en-têtes spéciaux) nécessitent un adaptateur dédié.

## Déploiement public — sécurité indispensable
- Place le service derrière un reverse proxy HTTPS (Caddy ou Nginx) et n'expose pas le port Node directement à Internet.
- Garde `.env` et `data/store.json` hors du dépôt Git et protège les sauvegardes.
- Sauvegarde `data/store.json` et conserve `ENCRYPTION_KEY` en lieu sûr : sans cette clé, les secrets fournisseurs ne pourront plus être déchiffrés.
- Configure `CORS_ORIGINS` avec les domaines exacts de tes sites. Ne laisse pas une origine ouverte en production.
- Ajoute pare-feu, surveillance, quotas/limites par client, facturation et politique de confidentialité avant d'ouvrir au public.
- Le rate limit inclus est global par IP et constitue une protection minimale, pas un système anti-abus complet.
- Ne mets jamais les clés fournisseurs dans le navigateur, le code client, ni dans un ZIP public.
- Le tableau d'administration est protégé par `ADMIN_TOKEN`; utilise HTTPS et un jeton long et aléatoire.
- Le stockage JSON convient à un petit déploiement mono-instance. Pour une forte charge ou plusieurs instances, remplace-le par PostgreSQL et ajoute une gestion de concurrence.

## Limites
Cette version relaie les endpoints Chat Completions compatibles OpenAI. Elle ne prend pas en charge nativement les APIs propres à Gemini/Anthropic si elles ne proposent pas de compatibilité OpenAI dans l'endpoint utilisé. Pas de promesse de gratuité : les coûts et limites restent ceux de chaque fournisseur.
