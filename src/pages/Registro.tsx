/**
 * /registro — destino do QR do cartão de agradecimento (embalagens de Shopee, Mercado Livre e TikTok).
 * Sem cara de loja: sem carrinho, preço nem vitrine. Cuidados com a peça, garantia legal e registro opcional (opt-in LGPD).
 * ?origem=shopee|mercadolivre|tiktok já marca onde comprou (dá para imprimir um QR por canal).
 */
import { Ban, CheckCircle2, Droplets, MessageCircle, ShieldCheck, Sun } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { formatPhone } from "../lib/format";
import { CONSENT_TEXT, OPTIN_ORIGIN_LABEL, registerOptin, type OptinOrigin } from "../lib/optin";
import { waLink } from "../lib/whatsapp";

const ORIGINS = Object.keys(OPTIN_ORIGIN_LABEL) as OptinOrigin[];
const SUPPORT_MSG = "Oi! Comprei uma peça da Alinaka e preciso de ajuda.";
const WARRANTY_MSG = "Oi! Comprei uma peça da Alinaka e encontrei um defeito. Vou mandar uma foto.";

export default function Registro() {
  const [params] = useSearchParams();
  const fromQr = params.get("origem") as OptinOrigin | null;
  const [nome, setNome] = useState("");
  const [phone, setPhone] = useState("");
  const [origem, setOrigem] = useState<OptinOrigin | null>(fromQr && ORIGINS.includes(fromQr) ? fromQr : null);
  const [produto, setProduto] = useState("");
  const [consent, setConsent] = useState(false);
  const [trap, setTrap] = useState(""); // campo escondido: robô preenche, gente não
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const prev = document.title;
    document.title = "Obrigado pela compra! — Alinaka";
    return () => {
      document.title = prev;
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!origem) return setError("Conte onde você comprou.");
    if (!consent) return setError("Para registrar, marque o aceite de contato pelo WhatsApp.");
    if (trap) return setDone(true);
    setBusy(true);
    try {
      await registerOptin({ nome, whatsapp: phone, origem, produto });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não deu para registrar agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-page">
      <header className="bg-brand">
        <div className="mx-auto flex max-w-2xl justify-center px-4 py-4">
          <img src="/logo-branco.svg" alt="Alinaka" className="h-10 w-auto" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-6">
        <section className="card p-6 text-center">
          <h1 className="text-3xl font-black">Obrigado pela compra!</h1>
          <p className="mx-auto mt-2 max-w-md text-ink/70">
            Sua peça foi impressa em 3D aqui em Vilhena/RO, uma camada de cada vez. Esperamos que ela traga muita alegria.
          </p>
          <a href={waLink(SUPPORT_MSG)} target="_blank" rel="noreferrer" className="btn mt-5 bg-[#25D366] px-5 py-3 text-white">
            <MessageCircle size={18} /> Falar no WhatsApp
          </a>
        </section>

        <section className="card p-6">
          <h2 className="text-xl font-black">Cuidados com a sua peça</h2>
          <ul className="mt-4 space-y-4">
            <Care icon={<Sun size={20} />} title="Longe do sol forte e do calor">
              Acima de 50 °C o material amolece e pode entortar — e isso acontece fácil dentro do carro fechado ou na janela ao sol.
            </Care>
            <Care icon={<Droplets size={20} />} title="Limpe com pano úmido">
              Um pano macio levemente úmido resolve. Nada de esponja áspera.
            </Care>
            <Care icon={<Ban size={20} />} title="Peça pintada: sem álcool">
              Álcool e produtos de limpeza fortes tiram a tinta. Use só o pano úmido.
            </Care>
          </ul>
        </section>

        <section className="card p-6">
          <div className="flex items-start gap-3">
            <span className="rounded-full bg-deal/10 p-2 text-deal"><ShieldCheck size={22} /></span>
            <div>
              <h2 className="text-xl font-black">Garantia de 90 dias</h2>
              <p className="mt-2 text-ink/75">
                Toda peça tem <b>90 dias de garantia contra defeito de fabricação</b>, como manda o Código de Defesa do Consumidor.
                A garantia <b>vale com ou sem registro</b> — você não precisa preencher nada para ter direito a ela.
              </p>
              <p className="mt-2 text-ink/75">
                Encontrou algum defeito? Chame a gente no WhatsApp com uma foto da peça e onde comprou. Se comprou pela Shopee, pelo Mercado Livre
                ou pelo TikTok, também pode abrir a solicitação pelo app da loja.
              </p>
              <a href={waLink(WARRANTY_MSG)} target="_blank" rel="noreferrer" className="btn-outline mt-4 py-2">
                <MessageCircle size={16} /> Acionar a garantia no WhatsApp
              </a>
            </div>
          </div>
        </section>

        <section className="card p-6" id="registrar">
          {done ? (
            <div className="text-center" role="status">
              <CheckCircle2 size={40} className="mx-auto text-deal" />
              <h2 className="mt-2 text-xl font-black">Peça registrada!</h2>
              <p className="mx-auto mt-1 max-w-sm text-ink/70">Obrigado. De vez em quando vamos mandar dicas e novidades. Para sair, é só mandar SAIR no WhatsApp.</p>
            </div>
          ) : (
            <>
              <h2 className="text-xl font-black">Registre sua peça <span className="text-base font-bold text-ink/50">(opcional)</span></h2>
              <p className="mt-1 text-sm text-ink/65">Receba no WhatsApp dicas de cuidado, novidades e ofertas da Alinaka.</p>
              <form onSubmit={submit} className="mt-4 space-y-3">
                <label className="block">
                  <span className="label">Seu nome</span>
                  <input className="input" value={nome} maxLength={120} autoComplete="name" onChange={(e) => setNome(e.target.value)} required />
                </label>
                <label className="block">
                  <span className="label">WhatsApp (com DDD)</span>
                  <input className="input" value={phone} inputMode="tel" autoComplete="tel" placeholder="(69) 99999-0000" onChange={(e) => setPhone(formatPhone(e.target.value))} required />
                </label>
                <fieldset>
                  <legend className="label">Onde comprou</legend>
                  <div className="flex flex-wrap gap-2">
                    {ORIGINS.map((o) => (
                      <button key={o} type="button" onClick={() => setOrigem(o)} aria-pressed={origem === o}
                        className={`rounded-full px-4 py-2 text-sm font-extrabold ring-1 transition ${origem === o ? "bg-ink text-on-ink ring-ink" : "bg-surface text-ink/70 ring-ink/15 hover:ring-ink/40"}`}>
                        {OPTIN_ORIGIN_LABEL[o]}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="block">
                  <span className="label">O que comprou</span>
                  <input className="input" value={produto} maxLength={160} placeholder="Ex.: chaveiro com nome, miniatura de caminhão" onChange={(e) => setProduto(e.target.value)} />
                </label>
                <label className="sr-only" aria-hidden="true">
                  Não preencha
                  <input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-cream p-3 text-sm">
                  <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-brand" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
                  <span>{CONSENT_TEXT}</span>
                </label>
                {error && <p className="rounded-lg bg-brand-soft p-3 text-sm font-bold text-brand" role="alert">{error}</p>}
                <button className="btn-primary w-full py-3" disabled={busy}>{busy ? "Registrando…" : "Registrar minha peça"}</button>
                <p className="text-xs text-ink/50">
                  Usamos seus dados só para falar com você pelo WhatsApp. Não vendemos nem repassamos para outras empresas. Para sair, mande SAIR no WhatsApp
                  ou peça para apagarmos seus dados.
                </p>
              </form>
            </>
          )}
        </section>
      </main>

      <footer className="py-6 text-center text-sm text-ink/50">
        <p className="font-bold">Alinaka · Afeto que ganha forma.</p>
        <p>Vilhena/RO · <a href="https://instagram.com/alinaka3d" target="_blank" rel="noreferrer" className="underline">@alinaka3d</a></p>
      </footer>
    </div>
  );
}

function Care({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="h-fit rounded-full bg-brand-soft p-2 text-brand">{icon}</span>
      <div>
        <p className="font-extrabold">{title}</p>
        <p className="text-sm text-ink/70">{children}</p>
      </div>
    </li>
  );
}
