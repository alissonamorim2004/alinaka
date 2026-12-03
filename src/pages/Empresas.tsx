import { Building2, Church, GraduationCap, ImagePlus, MessageCircle, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createQuote, uploadQuoteImage } from "../lib/api";
import { resizeImage } from "../lib/files";
import { formatPhone, onlyDigits } from "../lib/format";
import { quoteMessage, waLink } from "../lib/whatsapp";
import type { QuoteRequest } from "../types";

const occasions = ["Páscoa", "Dia das Mães", "Dia dos Pais", "Dia dos Professores", "Fim de ano / Natal", "Evento", "Brinde para clientes", "Igreja / retiro", "Outro"];

const MAX_IMAGES = 3;
const KEEP_AS_IS = ["image/png", "image/jpeg", "image/webp"];

/** Logo/PNG pequeno sobe como está (mantém transparência); foto grande de celular é reduzida. */
async function prepareImage(file: File): Promise<{ blob: Blob; ext: string }> {
  if (KEEP_AS_IS.includes(file.type) && file.size <= 3 * 1024 * 1024) {
    return { blob: file, ext: file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg" };
  }
  return { blob: await resizeImage(file, 2000, 0.88), ext: "jpg" };
}

const audiences = [
  { icon: Building2, title: "Empresas", text: "Brindes para clientes e colaboradores com o seu logo." },
  { icon: GraduationCap, title: "Escolas", text: "Lembrancinhas de datas comemorativas e formaturas." },
  { icon: Church, title: "Igrejas", text: "Lembranças de batismo, crisma, retiros e eventos." },
];

export default function Empresas() {
  const [form, setForm] = useState<QuoteRequest>({
    company: "",
    contactName: "",
    phone: "",
    email: "",
    occasion: occasions[0],
    quantity: 100,
    deadline: "",
    message: "",
  });
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<{ file: File; preview: string }[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const previews = useRef<string[]>([]);
  previews.current = files.map((f) => f.preview);
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const images = Array.from(list).filter((f) => f.type.startsWith("image/"));
    if (images.length < list.length) setError("Envie só imagens (JPG, PNG). Arquivos de vetor (PDF, AI, CDR) mande pelo WhatsApp.");
    const room = MAX_IMAGES - files.length;
    if (images.length > room) setError(`Até ${MAX_IMAGES} imagens por pedido.`);
    setFiles((fs) => [...fs, ...images.slice(0, room).map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
  }

  function removeFile(i: number) {
    setFiles((fs) => {
      URL.revokeObjectURL(fs[i].preview);
      return fs.filter((_, k) => k !== i);
    });
  }

  const set = <K extends keyof QuoteRequest>(k: K, v: QuoteRequest[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (onlyDigits(form.phone).length < 10) return setError("Informe um WhatsApp válido com DDD.");
    setSending(true);
    try {
      const images: string[] = [];
      for (const { file } of files) {
        const { blob, ext } = await prepareImage(file);
        images.push(await uploadQuoteImage(blob, ext));
      }
      const quote = { ...form, phone: onlyDigits(form.phone), images };
      await createQuote(quote);
      setForm(quote);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível enviar. Tente pelo WhatsApp.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="mx-auto max-w-7xl px-4 pt-10">
      <div className="grid gap-10 lg:grid-cols-[1fr_480px]">
        <div>
          <span className="inline-block rounded-full bg-brand-soft px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-brand">Para empresas</span>
          <h1 className="mt-4 text-4xl font-black leading-tight">Brindes personalizados com a sua marca.</h1>
          <p className="mt-4 text-lg text-ink/70">
            Pedidos a partir de 50 unidades, com preço menor por peça conforme a quantidade. Emitimos nota fiscal.
          </p>

          <div className="mt-8 space-y-3">
            {audiences.map((a) => (
              <div key={a.title} className="card flex gap-4 p-5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white"><a.icon size={20} /></span>
                <div>
                  <p className="font-extrabold">{a.title}</p>
                  <p className="text-ink/60">{a.text}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 rounded-lg bg-surface p-5">
            <p className="font-extrabold">Datas para se programar</p>
            <p className="mt-1 text-sm text-ink/60">Feche o pedido com pelo menos 4 semanas de antecedência. A produção de cada data é limitada.</p>
          </div>
        </div>

        <div className="card p-6 md:p-8">
          {sent ? (
            <div className="py-8 text-center">
              <h2 className="text-2xl font-black">Pedido de orçamento enviado!</h2>
              <p className="mt-2 text-ink/60">Respondemos em até 1 dia útil. Quer adiantar? Chama no WhatsApp.</p>
              <a href={waLink(quoteMessage(form))} target="_blank" rel="noreferrer" className="btn mt-6 w-full bg-[#25D366] text-white">
                <MessageCircle size={20} /> Enviar também no WhatsApp
              </a>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <h2 className="text-2xl font-black">Pedir orçamento</h2>
              <div>
                <label className="label" htmlFor="company">Empresa / escola / igreja *</label>
                <input id="company" className="input" required value={form.company} onChange={(e) => set("company", e.target.value)} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="contact">Seu nome *</label>
                  <input id="contact" className="input" required value={form.contactName} onChange={(e) => set("contactName", e.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="qphone">WhatsApp *</label>
                  <input id="qphone" className="input" required value={form.phone} onChange={(e) => set("phone", formatPhone(e.target.value))} inputMode="tel" />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="occasion">Ocasião</label>
                  <select id="occasion" className="input" value={form.occasion} onChange={(e) => set("occasion", e.target.value)}>
                    {occasions.map((o) => <option key={o}>{o}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="qty">Quantidade *</label>
                  <input id="qty" type="number" min={20} className="input" required value={form.quantity} onChange={(e) => set("quantity", Number(e.target.value))} />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="deadline">Precisa receber até</label>
                <input id="deadline" type="date" className="input" value={form.deadline} onChange={(e) => set("deadline", e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="msg">O que você imagina?</label>
                <textarea id="msg" className="input min-h-24" value={form.message} onChange={(e) => set("message", e.target.value)} placeholder="Ex.: chaveiro com o logo, coelhinho com o nome da escola…" />
              </div>
              <div>
                <p className="label">Imagens (opcional)</p>
                <p className="-mt-1 mb-2 text-xs text-ink/50">Logo, foto de referência ou um rascunho. Até {MAX_IMAGES} imagens.</p>
                <div className="flex flex-wrap gap-2">
                  {files.map((f, i) => (
                    <div key={f.preview} className="relative h-20 w-20 overflow-hidden rounded-lg bg-cream ring-1 ring-ink/10">
                      <img src={f.preview} alt={f.file.name} className="h-full w-full object-contain" />
                      <button
                        type="button"
                        onClick={() => removeFile(i)}
                        className="absolute right-1 top-1 rounded-full bg-ink/70 p-0.5 text-white hover:bg-brand"
                        aria-label={`Remover ${f.file.name}`}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                  {files.length < MAX_IMAGES && (
                    <button
                      type="button"
                      onClick={() => fileInput.current?.click()}
                      className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-ink/20 text-[11px] font-bold text-ink/50 transition hover:border-brand hover:text-brand"
                    >
                      <ImagePlus size={20} /> Adicionar
                    </button>
                  )}
                </div>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  hidden
                  onChange={(e) => {
                    setError(null);
                    addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>
              {error && <p className="rounded-xl bg-brand-soft p-3 text-sm font-bold text-brand">{error}</p>}
              <button className="btn-primary w-full" disabled={sending}>
                {sending ? (files.length ? "Enviando imagens…" : "Enviando…") : "Pedir orçamento"}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
