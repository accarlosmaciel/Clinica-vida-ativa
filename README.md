# Clínica Vida Ativa — Sistema de Gestão de Filas e Atendimento

Sistema web **Offline-First (PWA)** para gestão de filas, senhas, chamadas em TV e indicadores clínicos da **Clínica Vida Ativa**.

## Arquitetura

- **`packages/shared`**: Tipos TypeScript, máquina de estados de senhas, algoritmo de fila híbrida + anti-espera (*anti-starvation*) e contratos de sincronização offline.
- **`apps/api`**: Back-end Node.js + Express + WebSocket (`ws`) + PostgreSQL (`pg` em produção / `@electric-sql/pglite` embarcado em desenvolvimento sem depender de Docker/PostgreSQL local).
- **`apps/web`**: PWA em React + TypeScript + Tailwind CSS + IndexedDB (`Outbox` de mutações offline + reconciliação automática de conflitos).

## Regras de Negócio Implementadas

1. **Fila Híbrida**: Pacientes podem entrar na **Fila Geral** (chamados por qualquer fisioterapeuta disponível) ou vinculados a um **Fisioterapeuta Específico** (ex.: horários agendados).
2. **Prioridades + Anti-Espera**: `PRIORITARIO` (Idoso, Gestante, PCD, Lactante, Criança de Colo) e `AGENDADO` (dentro da janela do horário) têm peso maior, mas um contador configurável de alternância (`priorityQuotaBeforeNormal`) e promoção por tempo de espera (`normalAgingMinutes`) garantem que a fila normal nunca trave.
3. **Rechamadas e Ausência**: Até `2` rechamadas na TV (`3` chamadas no total, configurável). Após o limite, o profissional registra **Ausência** e a recepção pode **Reativar na Fila** com 1 clique.
4. **Resiliência Offline**: Mutações realizadas sem internet ficam armazenadas no IndexedDB (`outbox`) com `clientMutationId` e `baseVersion`. Ao reconectar, o endpoint `POST /api/sync/batch` garante idempotência e resolução segura de conflitos (ex.: dois profissionais chamando a mesma senha offline).

## Como Rodar Localmente

```bash
npm install
npm run dev
```

- **Front-end (PWA)**: `http://localhost:5173`
- **API + WebSocket**: `http://localhost:3001`

> Em desenvolvimento, se `DATABASE_URL` não estiver definido, a API utiliza PostgreSQL embarcado via PGlite na pasta `.pglite-data/`.

## Credenciais de Demonstração

| Perfil | E-mail | Senha |
|---|---|---|
| Recepção | `recepcao@vidaativa.com` | `recepcao123` |
| Fisioterapeuta 1 | `rafael@vidaativa.com` | `fisio123` |
| Fisioterapeuta 2 | `camila@vidaativa.com` | `fisio123` |
| Administração | `admin@vidaativa.com` | `admin123` |
| Painel TV | `tv@vidaativa.com` | `tv123` |

## Produção (VPS com Docker + PostgreSQL)

```bash
docker compose up -d --build
```

## Deploy na Vercel (Front-end + API Serverless)

O projeto já inclui `vercel.json` e `api/index.ts` para rodar o front-end estático (`apps/web/dist`) junto da API Express como Serverless Function (`/api/*`).

1. Conecte o repositório na Vercel (`https://github.com/accarlosmaciel/Clinica-vida-ativa`).
2. Configure as variáveis de ambiente no painel da Vercel:
   - `DATABASE_URL`: string de conexão PostgreSQL (ex.: Neon, Supabase ou Vercel Postgres) — recomendado para persistência em produção.
   - `JWT_SECRET`: chave secreta forte para assinatura dos tokens JWT.
3. Faça o deploy (o `vercel.json` executa `npm run build` automaticamente e habilita o fallback de atualização por polling HTTP quando WebSockets persistentes não estiverem disponíveis no ambiente serverless).
