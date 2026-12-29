/**
 * Checklist de particularidades do cliente (primeira versão, a partir do documento
 * "PARTICULARIDADES - PAM"). O modelo fica no código e as respostas no banco por chave do item:
 * mudar um rótulo não perde a resposta; remover um item só o esconde.
 *
 * Tipos de item:
 *  - texto: resposta curta · longo: parágrafo · opcao: uma das opções (+ observação)
 *  - acesso: portal de login. Guarda SÓ o login e onde a senha está guardada (cofre de senhas):
 *    senha não fica neste sistema.
 */
export type ItemKind = 'texto' | 'longo' | 'opcao' | 'acesso';

export interface ChecklistItem {
  key: string;
  label: string;
  kind: ItemKind;
  options?: string[];
  hint?: string;
}

export interface ChecklistSection {
  key: string;
  title: string;
  description?: string;
  items: ChecklistItem[];
}

const SIM_NAO = ['Sim', 'Não'];

export const CHECKLIST: ChecklistSection[] = [
  {
    key: 'gerais',
    title: 'Informações gerais',
    description: 'Já constam no PAM (aba Dados). Preencha aqui só o que faltar lá ou o que tiver particularidade.',
    items: [
      { key: 'cnpj', label: 'CNPJ', kind: 'texto' },
      { key: 'nome_fantasia', label: 'Razão social / nome fantasia', kind: 'texto' },
      { key: 'tipo_societario', label: 'Tipo societário', kind: 'opcao', options: ['LTDA', 'SLU', 'S.A.', 'MEI', 'EI', 'Outro'] },
      { key: 'cnae', label: 'CNAE principal e secundários', kind: 'longo' },
      { key: 'regime', label: 'Regime tributário', kind: 'opcao', options: ['Simples Nacional', 'Lucro Presumido', 'Lucro Real', 'Outro'] },
      { key: 'inicio_atividades', label: 'Data de início das atividades', kind: 'texto' },
      { key: 'responsavel_legal', label: 'Responsável legal', kind: 'texto', hint: 'Nome e contato. Evite registrar CPF aqui.' },
    ],
  },
  {
    key: 'contatos',
    title: 'Contatos',
    items: [
      { key: 'contatos_cliente', label: 'Contatos na empresa', kind: 'longo', hint: 'Nome, cargo, telefone e e-mail de cada um.' },
      { key: 'contatos_rc', label: 'Contatos na Rui Cadete', kind: 'longo', hint: 'Quem atende este cliente em cada área.' },
      { key: 'canal_preferido', label: 'Exigências de contato', kind: 'longo', hint: 'Ex.: só por telefone, por WhatsApp, por e-mail, horários.' },
    ],
  },
  {
    key: 'acessos',
    title: 'Acessos a portais',
    description: 'Registre o login e onde a senha está guardada. Senhas não ficam neste sistema: use o cofre de senhas da empresa.',
    items: [
      { key: 'ecac', label: 'Receita Federal (e-CAC)', kind: 'acesso' },
      { key: 'conectividade', label: 'Conectividade Social (Caixa)', kind: 'acesso' },
      { key: 'dctfweb', label: 'DCTFWeb / eSocial', kind: 'acesso' },
      { key: 'pgdas', label: 'PGDAS (Simples Nacional)', kind: 'acesso' },
      { key: 'sefaz', label: 'SEFAZ', kind: 'acesso', hint: 'Informe a UF no login ou na observação.' },
      { key: 'nfe', label: 'Nota Fiscal Eletrônica (NF-e)', kind: 'acesso' },
      { key: 'prefeitura', label: 'Prefeitura (ISS / NFS-e)', kind: 'acesso', hint: 'Informe a cidade.' },
      { key: 'outros_municipais', label: 'Outros sistemas municipais', kind: 'acesso', hint: 'Nome do sistema.' },
      { key: 'certificado', label: 'Certificado digital', kind: 'acesso', hint: 'Tipo (A1/A3), titular e vencimento.' },
      { key: 'drive', label: 'Drive / Dropbox', kind: 'acesso' },
    ],
  },
  {
    key: 'fiscal',
    title: 'Fiscal',
    items: [
      { key: 'beneficios', label: 'Benefícios fiscais ou incentivos', kind: 'opcao', options: SIM_NAO, hint: 'Ex.: PAT, Lei do Bem.' },
      { key: 'obrigacoes_acessorias', label: 'Obrigações acessórias específicas', kind: 'longo', hint: 'Ex.: REINF, DIRF, DCTFWeb.' },
      { key: 'escrituracao_fiscal', label: 'Escrituração fiscal', kind: 'texto', hint: 'ISS, ICMS, IPI, IRPJ, CSLL, PIS, COFINS etc.' },
      { key: 'retencoes', label: 'Retenções de impostos', kind: 'opcao', options: SIM_NAO, hint: 'Se sim, quais.' },
      { key: 'emissao_notas', label: 'Quem emite as notas fiscais', kind: 'opcao', options: ['O cliente', 'O escritório', 'Sistema específico'] },
      { key: 'integracoes', label: 'Sistema integrado com o escritório', kind: 'texto', hint: 'Ex.: Conta Azul, Omie, Nibo.' },
      { key: 'acesso_contador', label: 'Acesso concedido ao contador', kind: 'opcao', options: ['Sim', 'Não', 'Parcial'] },
      { key: 'processos', label: 'Processos judiciais ou fiscais em andamento', kind: 'opcao', options: SIM_NAO },
      { key: 'pendencias', label: 'Pendências com Receita, SEFAZ ou Prefeitura', kind: 'opcao', options: SIM_NAO },
      { key: 'fiscalizacoes', label: 'Histórico de fiscalizações', kind: 'texto', hint: 'Última data e resultado.' },
      { key: 'obrigacoes_setoriais', label: 'Obrigações setoriais', kind: 'texto', hint: 'Ex.: transporte, construção civil, saúde.' },
      { key: 'datas_importantes', label: 'Datas importantes', kind: 'longo', hint: 'Renovação de alvará, vencimento de licenças etc.' },
      { key: 'particularidades_fiscal', label: 'Particularidades do processo fiscal', kind: 'longo' },
    ],
  },
  {
    key: 'contabil',
    title: 'Contábil',
    items: [
      { key: 'escrituracao_contabil', label: 'Escrituração contábil', kind: 'opcao', options: ['Mensal', 'Trimestral', 'Anual', 'Não obrigatória'] },
      { key: 'documentos', label: 'Documentos enviados para a contabilidade', kind: 'longo' },
      { key: 'prazo_documentos', label: 'Prazo de envio da documentação', kind: 'texto' },
      { key: 'prazo_balancete', label: 'Prazo de envio do balancete ao cliente', kind: 'texto' },
      { key: 'particularidades_contabil', label: 'Particularidades do processo contábil', kind: 'longo' },
    ],
  },
  {
    key: 'dp',
    title: 'Departamento pessoal',
    items: [
      { key: 'funcionarios', label: 'Número de funcionários', kind: 'texto' },
      { key: 'convencao', label: 'Convenção coletiva aplicável', kind: 'texto' },
      { key: 'sindicatos', label: 'Sindicatos envolvidos', kind: 'texto' },
      { key: 'vinculos', label: 'Tipos de vínculo', kind: 'texto', hint: 'CLT, MEI, estagiários, autônomos etc.' },
      { key: 'folha', label: 'Folha de pagamento', kind: 'opcao', options: ['Mensal', 'Quinzenal', 'Outra'] },
      { key: 'data_pagamento', label: 'Data padrão de pagamento', kind: 'texto' },
      { key: 'beneficios_concedidos', label: 'Benefícios concedidos', kind: 'texto', hint: 'VR, VT, plano de saúde etc.' },
      { key: 'softwares_dp', label: 'Softwares de ponto ou folha', kind: 'texto' },
    ],
  },
];

export const CHECKLIST_ITEMS = new Map(CHECKLIST.flatMap((s) => s.items.map((i) => [i.key, { ...i, section: s.title }] as const)));
