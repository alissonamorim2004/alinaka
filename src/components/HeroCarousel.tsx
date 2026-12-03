import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

interface Slide {
  eyebrow: string;
  title: string;
  text: string;
  cta: string;
  to: string;
  image: string;
  bg: string;
  dark?: boolean;
  imageClass?: string;
}

const slides: Slide[] = [
  {
    eyebrow: "Novidade para caminhoneiros",
    title: "A miniatura do SEU caminhão",
    text: "Com a cor da sua cabine e o seu nome na porta. R$ 300 em até 2x sem juros.",
    cta: "Quero o meu",
    to: "/produto/miniatura-caminhao-personalizado",
    image: "/img/caminhao-6x2.jpg",
    bg: "bg-[linear-gradient(110deg,#16181c_0%,#262a31_55%,#1f2227_100%)]",
    dark: true,
    imageClass: "object-cover mix-blend-lighten",
  },
  {
    eyebrow: "Páscoa 2027 · empresas e escolas",
    title: "Lembrancinhas com a sua marca",
    text: "A partir de 50 unidades. Pedidos até 5 de março — produção limitada.",
    cta: "Pedir orçamento",
    to: "/empresas",
    image: "/img/porta-bombom-coelho.svg",
    bg: "bg-[linear-gradient(110deg,#d7392b_0%,#e65a3f_100%)]",
    dark: true,
  },
  {
    eyebrow: "Linha religiosa",
    title: "Fé que você pode presentear",
    text: "Cruzes, placas com versículo e lembrancinhas de batismo e crisma.",
    cta: "Ver religiosos",
    to: "/produtos?c=religiosos",
    image: "/img/cruz-ele-vive.svg",
    bg: "bg-[linear-gradient(110deg,#f7efe6_0%,#efe2d2_100%)]",
  },
];

export default function HeroCarousel() {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setI((n) => (n + 1) % slides.length), 6000);
    return () => clearInterval(t);
  }, [paused]);

  const go = (d: number) => setI((n) => (n + d + slides.length) % slides.length);

  return (
    <div
      className="group relative h-[330px] overflow-hidden rounded-xl md:h-[340px]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {slides.map((s, idx) => (
        <Link
          key={s.title}
          to={s.to}
          className={`absolute inset-0 flex flex-col transition-opacity md:flex-row duration-700 ${s.bg} ${idx === i ? "opacity-100" : "pointer-events-none opacity-0"}`}
          aria-hidden={idx !== i}
          tabIndex={idx === i ? 0 : -1}
        >
          {/* Celular: imagem em cima e texto embaixo, sem sobrepor. Desktop: texto à esquerda, imagem à direita. */}
          <div className={`relative z-10 order-2 flex flex-1 flex-col justify-center gap-1.5 px-5 pb-9 pt-1 md:order-none md:w-1/2 md:flex-none md:gap-2 md:p-12 ${s.dark ? "text-white" : "text-ink"}`}>
            <span className={`text-[11px] font-black uppercase tracking-wider md:text-xs ${s.dark ? "text-white/70" : "text-brand"}`}>{s.eyebrow}</span>
            <h2 className="text-2xl font-black leading-[1.05] md:text-5xl">{s.title}</h2>
            <p className={`hidden text-base md:block ${s.dark ? "text-white/80" : "text-ink/70"}`}>{s.text}</p>
            <span className={`mt-2 inline-flex w-fit items-center rounded-lg px-4 py-2 text-sm font-extrabold md:px-6 md:py-3 md:text-base ${s.dark ? "bg-surface text-ink" : "bg-brand text-white"}`}>
              {s.cta}
            </span>
          </div>
          <div className="relative order-1 h-[150px] w-full shrink-0 md:absolute md:inset-y-0 md:right-0 md:h-auto md:w-[55%]">
            <img src={s.image} alt="" className={`h-full w-full ${s.imageClass ?? "object-contain p-4 md:p-6"}`} />
          </div>
        </Link>
      ))}

      <button onClick={() => go(-1)} className="absolute left-2 top-1/2 z-20 hidden -translate-y-1/2 rounded-full bg-white/90 p-2 shadow transition group-hover:block" aria-label="Anterior">
        <ChevronLeft size={22} />
      </button>
      <button onClick={() => go(1)} className="absolute right-2 top-1/2 z-20 hidden -translate-y-1/2 rounded-full bg-white/90 p-2 shadow transition group-hover:block" aria-label="Próximo">
        <ChevronRight size={22} />
      </button>
      <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 gap-1.5">
        {slides.map((s, idx) => (
          <button
            key={s.title}
            onClick={() => setI(idx)}
            className={`h-2 rounded-full transition-all ${idx === i ? "w-6 bg-surface" : "w-2 bg-white/50"}`}
            aria-label={`Banner ${idx + 1}`}
          />
        ))}
      </div>
    </div>
  );
}
