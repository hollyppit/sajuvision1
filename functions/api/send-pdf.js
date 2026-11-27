/**
 * POST /api/send-pdf
 * 사주 분석 결과 PDF를 Resend API로 이메일 발송
 *
 * 요청 body (JSON):
 *   { email: string, name?: string, fileName?: string, pdfBase64: string }
 *
 * 환경변수 (Cloudflare Pages 대시보드):
 *   RESEND_API_KEY     - Resend API 키
 *   RESEND_FROM_EMAIL  - (선택) 발신 주소. 없으면 "운명의 거울 <noreply@mantrastudio.cc>" 사용
 *                        (mantrastudio.cc는 Resend에서 인증된 도메인)
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json',
};

// base64 기준 약 15MB (원본 PDF 약 11MB)
const MAX_BASE64_LEN = 15 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: corsHeaders });

const escHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function onRequestPost(context) {
  try {
    const RESEND_API_KEY = context.env.RESEND_API_KEY;
    const FROM = (context.env.RESEND_FROM_EMAIL || '').trim() || '운명의 거울 <noreply@mantrastudio.cc>';
    if (!RESEND_API_KEY) return json({ error: '메일 서버 설정이 되어 있지 않습니다.' }, 500);

    const body = await context.request.json();
    const email = String(body.email || '').trim();
    const name = String(body.name || '').slice(0, 30);
    let pdfBase64 = String(body.pdfBase64 || '');

    if (!EMAIL_RE.test(email) || email.length > 254) {
      return json({ error: '올바른 이메일 주소를 입력해 주세요.' }, 400);
    }

    // data URI 접두사 제거
    const comma = pdfBase64.indexOf(',');
    if (pdfBase64.startsWith('data:') && comma > -1) pdfBase64 = pdfBase64.slice(comma + 1);

    if (!pdfBase64 || pdfBase64.length > MAX_BASE64_LEN) {
      return json({ error: 'PDF 파일이 없거나 너무 큽니다.' }, 400);
    }
    // PDF 시그니처(%PDF-) 확인 → base64로 "JVBER"
    if (!pdfBase64.startsWith('JVBER')) {
      return json({ error: '올바른 PDF 파일이 아닙니다.' }, 400);
    }

    const date = new Date().toISOString().slice(0, 10);
    const safeFile = String(body.fileName || `운명의거울_${date}.pdf`)
      .replace(/[\\/:*?"<>|\r\n]/g, '_')
      .slice(0, 80);
    const fileName = safeFile.toLowerCase().endsWith('.pdf') ? safeFile : `${safeFile}.pdf`;

    const displayName = name ? `${escHtml(name)}님의 ` : '';
    const html = `
      <div style="font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;color:#2a2010;">
        <h2 style="color:#8b5e1a;margin:0 0 8px;">운명의 거울</h2>
        <p style="color:#999;font-size:12px;letter-spacing:2px;margin:0 0 24px;">사주로 읽는 전생과 미래의 인연</p>
        <p style="font-size:15px;line-height:1.8;">${displayName}사주 분석 결과를 PDF로 보내드립니다.<br>첨부된 파일을 확인해 주세요.</p>
        <p style="font-size:12px;color:#aaa;margin-top:32px;">본 메일은 발신 전용입니다.</p>
      </div>`;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM,
        to: [email],
        subject: `[운명의 거울] ${name ? name + '님의 ' : ''}사주 분석 결과`,
        html,
        attachments: [{ filename: fileName, content: pdfBase64 }],
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('[send-pdf] Resend error', res.status, data);
      return json({ error: '이메일 발송에 실패했습니다. 잠시 후 다시 시도해 주세요.' }, 502);
    }

    return json({ ok: true, id: data.id });
  } catch (err) {
    console.error('[send-pdf]', err);
    return json({ error: '이메일 발송 중 오류가 발생했습니다.' }, 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}
