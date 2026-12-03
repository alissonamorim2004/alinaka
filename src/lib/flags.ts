/**
 * Liga/desliga recursos da loja sem apagar código.
 *
 * SHOW_3D_VIEWER: botão "Ver em 3D" e miniatura 3D na página do produto. Desligado porque o modelo atual
 * do caminhão (public/models/caminhao-6x2.glb) é provisório. O three.js só entra por import dinâmico,
 * então com a flag desligada ele nunca é baixado pela loja (o painel continua usando para a prévia).
 */
export const SHOW_3D_VIEWER = false;
