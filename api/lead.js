/**
 * Vercel Serverless Function — Recebe lead do formulário do site
 * e cria Contato + Lead no Kommo via API v4.
 *
 * Endpoint: POST /api/lead
 * Body esperado: { name, whatsapp, email, utm_source?, utm_campaign?, gclid?, ... }
 *
 * Variáveis de ambiente necessárias (configurar na Vercel):
 *   KOMMO_SUBDOMAIN          → institutoodontologico11904
 *   KOMMO_TOKEN              → Long-Lived Token gerado no Kommo
 *   KOMMO_PIPELINE_ID        → ID do pipeline onde o lead será criado
 *   KOMMO_STATUS_ID          → ID do estágio inicial (ex: "Novo lead")
 *   KOMMO_RESPONSIBLE_USER_ID → (opcional) ID do vendedor responsável
 *   ALLOWED_ORIGIN           → ex: https://www.odontogaravelo.com.br
 */

const KOMMO_SUBDOMAIN = process.env.KOMMO_SUBDOMAIN;
const KOMMO_TOKEN = process.env.KOMMO_TOKEN;
const KOMMO_PIPELINE_ID = parseInt(process.env.KOMMO_PIPELINE_ID, 10);
const KOMMO_STATUS_ID = parseInt(process.env.KOMMO_STATUS_ID, 10);
const KOMMO_RESPONSIBLE_USER_ID = process.env.KOMMO_RESPONSIBLE_USER_ID
  ? parseInt(process.env.KOMMO_RESPONSIBLE_USER_ID, 10)
  : null;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';

const KOMMO_BASE = `https://${KOMMO_SUBDOMAIN}.kommo.com/api/v4`;

// ─────────────────────────────────────────────────────────────────────
// Helper: chamada autenticada à API do Kommo
// ─────────────────────────────────────────────────────────────────────
async function kommoFetch(path, options = {}) {
  const res = await fetch(`${KOMMO_BASE}${path}`, {
    ...options,
    headers: {
      'Authorization': `Bearer ${KOMMO_TOKEN}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }

  if (!res.ok) {
    const err = new Error(`Kommo API ${res.status}: ${JSON.stringify(data)}`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

// ─────────────────────────────────────────────────────────────────────
// Validação básica anti-spam
// ─────────────────────────────────────────────────────────────────────
function validateLead(body) {
  const errors = [];
  const name = (body.name || '').trim();
  const whatsapp = (body.whatsapp || '').trim();
  const email = (body.email || '').trim();

  if (name.length < 2) errors.push('name');
  if (whatsapp.replace(/\D/g, '').length < 10) errors.push('whatsapp');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('email');

  // Honeypot (campo escondido que bots preenchem)
  if (body._honeypot) errors.push('honeypot');

  return { valid: errors.length === 0, errors, name, whatsapp, email };
}

// ─────────────────────────────────────────────────────────────────────
// Handler principal
// ─────────────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;

    // 1) Validar
    const { valid, errors, name, whatsapp, email } = validateLead(body);
    if (!valid) {
      return res.status(400).json({ error: 'Invalid payload', fields: errors });
    }

    // 2) Montar tag dinâmica conforme origem (UTMs)
    const utmSource = (body.utm_source || '').toLowerCase();
    let leadTag = 'Site';
    if (utmSource.includes('google') || body.gclid) leadTag = 'Google Ads';
    else if (utmSource.includes('facebook') || utmSource.includes('fb') || body.fbclid) leadTag = 'Facebook Ads';
    else if (utmSource.includes('instagram') || utmSource.includes('ig')) leadTag = 'Instagram Ads';

    // 3) Criar Contato + Lead em uma única chamada usando o endpoint complex
    //    (POST /leads/complex cria Lead + Contato + Tags em uma operação atômica)
    const complexPayload = [{
      name: `Lead Site - ${name}`,
      pipeline_id: KOMMO_PIPELINE_ID,
      status_id: KOMMO_STATUS_ID,
      ...(KOMMO_RESPONSIBLE_USER_ID && { responsible_user_id: KOMMO_RESPONSIBLE_USER_ID }),
      _embedded: {
        contacts: [{
          name: name,
          ...(KOMMO_RESPONSIBLE_USER_ID && { responsible_user_id: KOMMO_RESPONSIBLE_USER_ID }),
          custom_fields_values: [
            {
              field_code: 'PHONE',
              values: [{ value: whatsapp, enum_code: 'MOB' }],
            },
            {
              field_code: 'EMAIL',
              values: [{ value: email, enum_code: 'WORK' }],
            },
          ],
        }],
        tags: [{ name: leadTag }],
      },
    }];

    const kommoResponse = await kommoFetch('/leads/complex', {
      method: 'POST',
      body: JSON.stringify(complexPayload),
    });

    // 4) (Opcional) Adicionar uma Nota no lead com os UTMs para o vendedor ver
    const leadId = kommoResponse?.[0]?.id;
    if (leadId && (body.utm_source || body.gclid || body.utm_campaign)) {
      const noteText = [
        '📊 Origem do lead:',
        body.utm_source   && `• Source: ${body.utm_source}`,
        body.utm_medium   && `• Medium: ${body.utm_medium}`,
        body.utm_campaign && `• Campanha: ${body.utm_campaign}`,
        body.utm_content  && `• Anúncio: ${body.utm_content}`,
        body.utm_term     && `• Palavra-chave: ${body.utm_term}`,
        body.gclid        && `• GCLID: ${body.gclid}`,
        body.page_url     && `• Página: ${body.page_url}`,
      ].filter(Boolean).join('\n');

      try {
        await kommoFetch(`/leads/${leadId}/notes`, {
          method: 'POST',
          body: JSON.stringify([{
            note_type: 'common',
            params: { text: noteText },
          }]),
        });
      } catch (noteErr) {
        // Falha na nota não invalida o lead — só loga
        console.warn('Falha ao criar nota:', noteErr.message);
      }
    }

    console.log(`[OK] Lead criado: ${leadId} - ${name}`);
    return res.status(200).json({ ok: true, lead_id: leadId });

  } catch (err) {
    console.error('[ERRO] Falha ao processar lead:', err.message, err.payload);
    // Retorna 200 para o site não travar o redirect — o lead falhou mas o erro
    // ficou logado na Vercel para você investigar.
    return res.status(200).json({ ok: false, error: 'internal' });
  }
}
