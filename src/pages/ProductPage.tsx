import {
  Check,
  ChevronRight,
  CreditCard,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  Rotate3d,
  Ruler,
  ShieldCheck,
  Truck,
  Zap,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ProductCard, { productBadges } from "../components/ProductCard";
import ProductImage from "../components/ProductImage";
import ReferencePhotos from "../components/ReferencePhotos";
import { categories } from "../data/catalog";
import { formatBRL, unitPriceFor } from "../lib/format";
import { SHOW_3D_VIEWER } from "../lib/flags";
import { LIMITS } from "../lib/limits";
import { colorsInStock, useAvailableColors } from "../lib/useAvailableColors";
import { useProducts } from "../lib/useProducts";
import { waLink } from "../lib/whatsapp";
import { useCart } from "../store/cart";

// three.js só é baixado quando o cliente abre o 3D (e só se SHOW_3D_VIEWER estiver ligado)
const Model3D = lazy(() => import("../components/Model3D"));

const swatch: Record<string, string> = {
  Branco: "bg-surface",
  Preto: "bg-ink",
  Marmorizado: "bg-[conic-gradient(at_30%_30%,#e7e2dc,#9a948d,#f3efe9,#7d776f,#e7e2dc)]",
};

export default function ProductPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { products, loading } = useProducts();
  const add = useCart((s) => s.add);
  const avail = useAvailableColors();
  const product = products.find((p) => p.slug === slug);

  const [quantity, setQuantity] = useState(1);
  const [text, setText] = useState("");
  const [color, setColor] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState("");
  const [touched, setTouched] = useState(false);
  const [added, setAdded] = useState(false);
  const [refPhotos, setRefPhotos] = useState<string[]>([]);
  const [refBusy, setRefBusy] = useState(false);
  const [refWait, setRefWait] = useState(false);
  // Índice da foto exibida, ou "3d"
  const [view, setView] = useState<number | "3d">(0);

  useEffect(() => {
    setQuantity(1);
    setText("");
    setColor(undefined);
    setNotes("");
    setTouched(false);
    setAdded(false);
    setRefWait(false);
    setView(0);
  }, [slug]);

  if (loading) return <p className="mx-auto max-w-7xl px-4 pt-10 text-ink/50">Carregando…</p>;
  if (!product)
    return (
      <div className="mx-auto max-w-7xl px-4 pt-10">
        <p className="font-bold">Produto não encontrado.</p>
        <Link to="/produtos" className="mt-4 inline-block font-extrabold text-brand">Voltar para os produtos</Link>
      </div>
    );

  const c = product.customization;
  const category = categories.find((x) => x.slug === product.category);
  // Só cor com carretel em estoque (acima do alerta); sem estoque cadastrado, todas as do produto
  const colorList = colorsInStock(c.colors, avail);
  const selectedColor = color && colorList.some((x) => x.name === color) ? color : colorList[0]?.name;
  const unit = unitPriceFor(product, quantity);
  const total = unit * quantity;
  const textMissing = !!c.text?.required && text.trim() === "";
  // Limite do produto, nunca acima do que o servidor aceita
  const textMax = Math.min(c.text?.maxLength ?? LIMITS.text, LIMITS.text);
  const photos = [product.image, ...(product.gallery ?? [])].filter((x): x is string => !!x);
  const photoIdx = typeof view === "number" && view < photos.length ? view : 0;
  const has3d = SHOW_3D_VIEWER && !!product.model;
  const showThumbs = photos.length + (has3d ? 1 : 0) > 1;
  const related = products.filter((p) => p.id !== product.id && p.category === product.category)
    .concat(products.filter((p) => p.id !== product.id && p.category !== product.category))
    .slice(0, 5);

  function handleAdd(goToCart: boolean) {
    setTouched(true);
    setRefWait(refBusy);
    if (!product || textMissing || refBusy) {
      document.getElementById("personalizacao")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    add(product.id, quantity, {
      text: text.trim() || undefined,
      color: selectedColor,
      notes: notes.trim() || undefined,
      images: refPhotos.length ? refPhotos : undefined,
    });
    if (goToCart) navigate("/carrinho");
    else setAdded(true);
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pt-4">
      <nav className="flex flex-wrap items-center gap-1 text-xs font-semibold text-ink/50">
        <Link to="/" className="hover:text-brand">Início</Link>
        <ChevronRight size={12} />
        <Link to={`/produtos?c=${product.category}`} className="hover:text-brand">{category?.name}</Link>
        <ChevronRight size={12} />
        <span className="text-ink/70">{product.name}</span>
      </nav>

      <div className="mt-3 grid gap-6 rounded-xl bg-surface ring-1 ring-ink/5 p-4 md:p-6 grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_320px]">
        {/* Imagem */}
        <div className="min-w-0">
          <div className="relative aspect-square overflow-hidden rounded-lg bg-cream">
            {view === "3d" && has3d && product.model ? (
              <Suspense fallback={null}>
                <Model3D url={product.model} color={selectedColor} doorText={c.text ? text : undefined} />
              </Suspense>
            ) : photos.length > 0 ? (
              <img src={photos[photoIdx]} alt={product.name} className="h-full w-full object-cover" />
            ) : (
              <ProductImage product={product} />
            )}
            {view !== "3d" && (
              <div className="pointer-events-none absolute left-3 top-3 flex flex-col items-start gap-1">
                {productBadges(product).map((b) => (
                  <span key={b.label} className={`rounded px-2 py-0.5 text-[11px] font-black tracking-wide ${b.cls}`}>{b.label}</span>
                ))}
              </div>
            )}
            {has3d && view !== "3d" && (
              <button
                type="button"
                onClick={() => setView("3d")}
                className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-sm font-extrabold text-white shadow-md transition hover:bg-brand-dark"
              >
                <Rotate3d size={16} /> Ver em 3D
              </button>
            )}
          </div>
          {showThumbs && (
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {photos.map((src, i) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setView(i)}
                  aria-label={`Foto ${i + 1}`}
                  className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-cream ring-2 transition ${view === i ? "ring-brand" : "ring-transparent hover:ring-ink/20"}`}
                >
                  <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />
                </button>
              ))}
              {has3d && (
                <button
                  type="button"
                  onClick={() => setView("3d")}
                  aria-label="Ver em 3D"
                  className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg bg-brand-soft text-brand ring-2 transition ${view === "3d" ? "ring-brand" : "ring-transparent hover:ring-brand/40"}`}
                >
                  <Rotate3d size={22} />
                  <span className="text-[11px] font-black">3D</span>
                </button>
              )}
            </div>
          )}
          <p className="mt-2 text-center text-xs text-ink/40">
            {view === "3d"
              ? "Arraste para girar · roda do mouse ou dois dedos para aproximar. Modelo ilustrativo."
              : "Imagem ilustrativa. Cada peça é feita sob encomenda."}
          </p>
        </div>

        {/* Informações e personalização */}
        <div className="min-w-0">
          <h1 className="text-2xl font-black leading-tight md:text-[28px]">{product.name}</h1>
          <p className="mt-1 text-sm text-ink/60">{product.shortDescription}</p>

          <div className="mt-4">
            <p className="text-[34px] font-black leading-none">{formatBRL(product.price)}</p>
            {product.maxInstallments > 1 && (
              <p className="mt-1 font-bold text-deal">em {product.maxInstallments}x {formatBRL(product.price / product.maxInstallments)} sem juros</p>
            )}
          </div>

          {product.tiers && (
            <div className="mt-4 overflow-hidden rounded-lg border border-ink/10">
              <p className="bg-cream px-3 py-2 text-xs font-black uppercase tracking-wide text-ink/60">Preço por quantidade</p>
              <div className="grid grid-cols-4 divide-x divide-ink/10 text-center">
                {[{ min: 1, price: product.price }, ...product.tiers].map((t, i, arr) => {
                  const next = arr[i + 1];
                  const on = quantity >= t.min && (!next || quantity < next.min);
                  return (
                    <button
                      key={t.min}
                      type="button"
                      onClick={() => setQuantity(t.min)}
                      className={`px-2 py-2.5 transition ${on ? "bg-brand text-white" : "hover:bg-cream"}`}
                    >
                      <span className={`block text-[11px] font-bold ${on ? "text-white/80" : "text-ink/50"}`}>
                        {next ? `${t.min}–${next.min - 1} un.` : `${t.min}+ un.`}
                      </span>
                      <span className="block text-sm font-black">{formatBRL(t.price)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div id="personalizacao" className="mt-6 space-y-5">
            {c.text && (
              <div>
                <label className="label" htmlFor="text">
                  {c.text.label} {c.text.required && <span className="text-brand">*</span>}
                </label>
                <input
                  id="text"
                  className={`input ${touched && textMissing ? "border-brand ring-2 ring-brand/20" : ""}`}
                  value={text}
                  maxLength={textMax}
                  placeholder={c.text.placeholder}
                  onChange={(e) => setText(e.target.value)}
                />
                <div className="mt-1 flex justify-between text-xs text-ink/50">
                  <span>{touched && textMissing && <span className="font-bold text-brand">Preencha para continuar.</span>}</span>
                  <span>{text.length}/{textMax}</span>
                </div>
              </div>
            )}

            {!!c.colors?.length && !colorList.length && avail && (
              <p className="rounded-lg bg-cream px-3 py-2 text-sm text-ink/70">As cores deste produto estão em reposição. Faça o pedido e combinamos a cor pelo WhatsApp.</p>
            )}
            {colorList.length > 0 && (
              <div>
                <p className="label">Cor: <span className="text-ink">{selectedColor}</span></p>
                <div className="flex flex-wrap gap-2">
                  {colorList.map(({ name: col, hex }) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setColor(col)}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold transition ${selectedColor === col ? "border-brand bg-brand-soft/50 text-brand" : "border-ink/15 hover:border-ink/40"}`}
                    >
                      <span className={`h-5 w-5 rounded-full border border-ink/20 ${swatch[col] ?? (hex ? "" : "bg-ink/20")}`} style={swatch[col] || !hex ? undefined : { background: hex }} />
                      {col}
                      {selectedColor === col && <Check size={14} />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {c.photoReference && (
              <div>
                <ReferencePhotos resetKey={product.id} onChange={setRefPhotos} onBusyChange={(b) => { setRefBusy(b); if (!b) setRefWait(false); }} />
                {refWait && refBusy && <p className="mt-2 text-xs font-bold text-brand">Espere as fotos terminarem de enviar.</p>}
              </div>
            )}

            <div>
              <label className="label" htmlFor="notes">Observações (opcional)</label>
              <textarea id="notes" className="input min-h-20" maxLength={LIMITS.itemNotes} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Algum detalhe que a gente precisa saber?" />
            </div>
          </div>
        </div>

        {/* Caixa de compra */}
        <aside className="h-fit rounded-xl border border-ink/10 p-5 lg:sticky lg:top-36">
          <p className="flex items-center gap-1.5 font-extrabold text-deal">
            <Zap size={16} className="fill-deal" /> Pronto em {product.productionDays} dias úteis
          </p>
          <p className="mt-1 text-sm text-ink/60">Produção sob encomenda, depois da confirmação do pagamento.</p>

          <div className="mt-4 space-y-2 text-sm">
            <p className="flex items-start gap-2"><MapPin size={16} className="mt-0.5 shrink-0 text-ink/50" /> <span><b>Retirada grátis</b> ou entrega em Vilhena</span></p>
            <p className="flex items-start gap-2"><Truck size={16} className="mt-0.5 shrink-0 text-ink/50" /> <span>Envio para todo o Brasil</span></p>
            {product.size && <p className="flex items-start gap-2"><Ruler size={16} className="mt-0.5 shrink-0 text-ink/50" /> <span>{product.size}</span></p>}
          </div>

          <div className="mt-5">
            <p className="label">Quantidade</p>
            <div className="flex items-center justify-between rounded-lg border border-ink/15">
              <button type="button" className="p-3 text-ink/60 hover:text-brand" onClick={() => setQuantity((q) => Math.max(1, q - 1))} aria-label="Diminuir"><Minus size={16} /></button>
              <input
                className="w-20 bg-transparent text-center text-lg font-black outline-none"
                value={quantity}
                inputMode="numeric"
                aria-label="Quantidade"
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1))}
              />
              <button type="button" className="p-3 text-ink/60 hover:text-brand" onClick={() => setQuantity((q) => q + 1)} aria-label="Aumentar"><Plus size={16} /></button>
            </div>
          </div>

          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-sm text-ink/60">{quantity > 1 ? `${quantity} × ${formatBRL(unit)}` : "Total"}</span>
            <span className="text-2xl font-black">{formatBRL(total)}</span>
          </div>

          <button className="btn-primary mt-4 w-full py-3.5 text-base" onClick={() => handleAdd(true)}>Comprar agora</button>
          <button className="btn-soft mt-2 w-full" onClick={() => handleAdd(false)}>
            {added ? <><Check size={18} /> Adicionado ao carrinho</> : "Adicionar ao carrinho"}
          </button>

          <div className="mt-5 space-y-2 border-t border-ink/10 pt-4 text-xs text-ink/60">
            <p className="flex items-center gap-2"><CreditCard size={15} /> Pix ou cartão{product.maxInstallments > 1 ? ` em até ${product.maxInstallments}x sem juros` : ""}</p>
            <p className="flex items-center gap-2"><ShieldCheck size={15} /> Você aprova a personalização antes da produção</p>
            <a href={waLink(`Olá! Tenho uma dúvida sobre: ${product.name}`)} target="_blank" rel="noreferrer" className="flex items-center gap-2 font-bold text-deal hover:underline">
              <MessageCircle size={15} /> Tirar dúvida no WhatsApp
            </a>
          </div>
        </aside>
      </div>

      <section className="mt-4 rounded-xl bg-surface ring-1 ring-ink/5 p-4 md:p-6">
        <h2 className="text-xl font-black">Descrição</h2>
        <p className="mt-3 max-w-3xl leading-relaxed text-ink/75">{product.description}</p>
      </section>

      {related.length > 0 && (
        <section className="mt-4 rounded-xl bg-surface ring-1 ring-ink/5 p-4 md:p-5">
          <h2 className="mb-4 text-xl font-black">Você também pode gostar</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {related.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        </section>
      )}
    </div>
  );
}
