import type { Category, Product } from "../types";

/**
 * Catálogo local — usado quando o Supabase não está configurado
 * e como referência para o seed em supabase/migrations/001_init.sql.
 * Preços são valores iniciais de exemplo: revisar antes de publicar.
 */

export const STOCK_COLORS = ["Branco", "Preto", "Marmorizado"];

export const categories: Category[] = [
  { slug: "caminhoes", name: "Caminhões", description: "A miniatura do SEU caminhão, com a sua cor e o seu nome." },
  { slug: "religiosos", name: "Religiosos", description: "Cruzes, placas com versículo e lembrancinhas de batismo, crisma e primeira comunhão." },
  { slug: "chaveiros", name: "Chaveiros", description: "Com nome, com frase ou com o logo da sua empresa." },
  { slug: "pascoa", name: "Páscoa", description: "Porta-bombom, chaveiros e lembrancinhas para escolas e empresas." },
  { slug: "pets", name: "Pets", description: "Miniatura do seu bichinho, feita a partir de fotos." },
  { slug: "decoracao", name: "Decoração", description: "Placas de porta, letreiros e peças para casa e comércio." },
];

export const products: Product[] = [
  {
    id: "p-caminhao-6x2",
    slug: "miniatura-caminhao-personalizado",
    name: "Miniatura do seu caminhão",
    category: "caminhoes",
    price: 300,
    maxInstallments: 2,
    shortDescription: "Cavalo mecânico 6x2 com a cor da sua cabine e o seu nome na porta.",
    description:
      "Miniatura de cavalo mecânico com cerca de 18 cm, impressa em camadas e acabada à mão. Você escolhe a cor da cabine e o nome que vai na porta — o seu, da sua esposa, dos filhos ou da transportadora. Depois do pedido, mande uma foto do seu caminhão no WhatsApp para a gente deixar o mais parecido possível. Modelo genérico estilo europeu, sem logotipo de montadora.",
    productionDays: 7,
    size: "≈ 18 cm de comprimento",
    image: "/img/caminhao-6x2-quadrado.jpg",
    model: "/models/caminhao-6x2.glb",
    customization: {
      text: { label: "Nome na porta", placeholder: "Ex.: João & Maria", maxLength: 18, required: false },
      colors: STOCK_COLORS,
      photoReference: true,
    },
    featured: true,
    active: true,
  },
  {
    id: "p-chaveiro-nome",
    slug: "chaveiro-com-nome",
    name: "Chaveiro com nome",
    category: "chaveiros",
    price: 15,
    tiers: [
      { min: 50, price: 9 },
      { min: 100, price: 7.5 },
      { min: 200, price: 6 },
    ],
    maxInstallments: 1,
    shortDescription: "Nome em relevo com argola. Ótimo para lembrancinha.",
    description:
      "Chaveiro com o nome em relevo, letras arredondadas e argola reforçada. A partir de 50 unidades o preço cai — ideal para festa, escola, igreja e empresa.",
    productionDays: 2,
    size: "≈ 5 × 2 cm",
    image: "/img/chaveiro-nome.svg",
    customization: {
      text: { label: "Nome", placeholder: "Ex.: Ana", maxLength: 12, required: true },
      colors: STOCK_COLORS,
    },
    featured: true,
    active: true,
  },
  {
    id: "p-chaveiro-empresa",
    slug: "chaveiro-logo-empresa",
    name: "Chaveiro com logo da empresa",
    category: "chaveiros",
    price: 12,
    tiers: [
      { min: 50, price: 8.5 },
      { min: 100, price: 7 },
      { min: 200, price: 5.5 },
    ],
    maxInstallments: 1,
    shortDescription: "Brinde para clientes e colaboradores, com o seu logo.",
    description:
      "Chaveiro com o logo ou o nome da sua empresa. Depois do pedido, envie o logo em boa resolução pelo WhatsApp. Para pedidos acima de 200 unidades, peça um orçamento na página Para empresas.",
    productionDays: 5,
    size: "≈ 5 × 3 cm",
    image: "/img/chaveiro-empresa.svg",
    customization: {
      text: { label: "Nome da empresa", placeholder: "Ex.: Mercado Bom Preço", maxLength: 24, required: true },
      colors: STOCK_COLORS,
    },
    active: true,
  },
  {
    id: "p-cruz-ele-vive",
    slug: "cruz-ele-vive",
    name: "Cruz de mesa “Ele vive”",
    category: "religiosos",
    price: 39,
    maxInstallments: 1,
    shortDescription: "Cruz de mesa com a frase em relevo na base.",
    description:
      "Cruz de mesa com base e a frase “Ele vive” em relevo. Fica linda em estante, escrivaninha e altar de casa. Pode trocar a frase.",
    productionDays: 3,
    size: "≈ 15 cm de altura",
    image: "/img/cruz-ele-vive.svg",
    customization: {
      text: { label: "Frase na base", placeholder: "Ele vive", maxLength: 24, required: false },
      colors: STOCK_COLORS,
    },
    featured: true,
    active: true,
  },
  {
    id: "p-placa-versiculo",
    slug: "placa-versiculo-personalizada",
    name: "Placa com versículo",
    category: "religiosos",
    price: 49,
    maxInstallments: 1,
    shortDescription: "O versículo ou a frase que você quiser, em relevo.",
    description:
      "Placa decorativa com o versículo ou a frase que você escolher, em relevo. Para casa, igreja, consultório ou presente.",
    productionDays: 3,
    size: "≈ 20 × 10 cm",
    image: "/img/placa-versiculo.svg",
    customization: {
      text: { label: "Versículo ou frase", placeholder: "Ex.: Tudo posso naquele que me fortalece", maxLength: 60, required: true },
      colors: STOCK_COLORS,
    },
    active: true,
  },
  {
    id: "p-lembrancinha-batismo",
    slug: "lembrancinha-batismo",
    name: "Lembrancinha de batismo",
    category: "religiosos",
    price: 9,
    tiers: [
      { min: 30, price: 8 },
      { min: 50, price: 7 },
    ],
    maxInstallments: 1,
    shortDescription: "Com nome e data. Também para crisma e primeira comunhão.",
    description:
      "Lembrancinha com nome e data do sacramento. Pedido a partir de 1 unidade, com preço menor a partir de 30. Informe nas observações se é batismo, crisma ou primeira comunhão.",
    productionDays: 5,
    size: "≈ 6 cm",
    image: "/img/lembrancinha-batismo.svg",
    customization: {
      text: { label: "Nome e data", placeholder: "Ex.: Miguel — 12/04/2027", maxLength: 30, required: true },
      colors: STOCK_COLORS,
    },
    active: true,
  },
  {
    id: "p-porta-bombom-coelho",
    slug: "porta-bombom-coelho",
    name: "Porta-bombom coelho",
    category: "pascoa",
    price: 14,
    tiers: [
      { min: 50, price: 11 },
      { min: 100, price: 9 },
      { min: 200, price: 7.5 },
    ],
    maxInstallments: 1,
    shortDescription: "Lembrancinha de Páscoa para escola e empresa.",
    description:
      "Coelhinho porta-bombom. Pode levar o nome da criança, da escola ou da empresa. Pedidos de Páscoa até 5 de março.",
    productionDays: 5,
    size: "≈ 8 cm",
    image: "/img/porta-bombom-coelho.svg",
    customization: {
      text: { label: "Nome (opcional)", placeholder: "Ex.: Escola Sementinha", maxLength: 20, required: false },
      colors: STOCK_COLORS,
    },
    featured: true,
    active: true,
  },
  {
    id: "p-pet",
    slug: "miniatura-do-seu-pet",
    name: "Miniatura do seu pet",
    category: "pets",
    price: 150,
    maxInstallments: 2,
    shortDescription: "Feita a partir das fotos do seu bichinho.",
    description:
      "Miniatura do seu cachorro ou gato, feita a partir de fotos. Depois do pedido, mande no WhatsApp 3 fotos: de frente, de lado e de cima.",
    productionDays: 10,
    size: "≈ 10 cm",
    image: "/img/pet.svg",
    customization: {
      text: { label: "Nome do pet (vai na base)", placeholder: "Ex.: Thor", maxLength: 14, required: false },
      photoReference: true,
    },
    active: true,
  },
  {
    id: "p-placa-porta",
    slug: "placa-de-porta-com-nome",
    name: "Placa de porta com nome",
    category: "decoracao",
    price: 45,
    maxInstallments: 1,
    shortDescription: "Para quarto, consultório, sala ou comércio.",
    description: "Placa de porta com o nome em relevo e furo ou fita dupla face para fixar.",
    productionDays: 3,
    size: "≈ 20 × 8 cm",
    image: "/img/placa-porta.svg",
    customization: {
      text: { label: "Texto da placa", placeholder: "Ex.: Quarto da Helena", maxLength: 24, required: true },
      colors: STOCK_COLORS,
    },
    active: true,
  },
];

export const DELIVERY_OPTIONS: Record<
  "retirada" | "entrega_vilhena" | "envio",
  { label: string; fee: number; hint: string }
> = {
  retirada: { label: "Retirar em Vilhena", fee: 0, hint: "Combinamos o local pelo WhatsApp." },
  entrega_vilhena: { label: "Entrega em Vilhena", fee: 10, hint: "Entregamos no seu endereço." },
  envio: { label: "Envio para outra cidade", fee: 0, hint: "Frete calculado e combinado pelo WhatsApp." },
};
