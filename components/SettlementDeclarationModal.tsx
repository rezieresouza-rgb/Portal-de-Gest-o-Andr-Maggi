import React, { useState, useRef } from 'react';
import {
  X,
  Printer,
  Download,
  CheckCircle2,
  Award,
  Building2,
  FileText
} from 'lucide-react';
import { Contract, ContractStatus } from '../types';
import { supabase } from '../supabaseClient';

interface SettlementDeclarationModalProps {
  isOpen: boolean;
  onClose: () => void;
  contract: Contract;
  stats: {
    totalValue: number;
    totalSpent: number;
    remainingValue: number;
    daysRemaining: number;
  };
  paymentGuides: any[];
  consumptionStatements: any[];
  onDeclarationEmitted?: () => void;
}

const SettlementDeclarationModal: React.FC<SettlementDeclarationModalProps> = ({
  isOpen,
  onClose,
  contract,
  stats,
  paymentGuides,
  consumptionStatements,
  onDeclarationEmitted
}) => {
  const todayLong = new Date().toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  const [activeTab, setActiveTab] = useState<'config' | 'preview'>('preview');
  const [supplierLegalName, setSupplierLegalName] = useState(
    (contract.supplierFullName || contract.supplierName || '').toUpperCase()
  );
  const [supplierCnpj, setSupplierCnpj] = useState(contract.supplierCnpj || '');
  const [supplierAddress, setSupplierAddress] = useState(
    contract.supplierLocation || 'COLÍDER - MT'
  );
  const [supplierContact, setSupplierContact] = useState(
    [contract.supplierPhone, contract.supplierEmail].filter(Boolean).join(' • ')
  );
  const [supplierRepName, setSupplierRepName] = useState('');
  const [supplierRepCpf, setSupplierRepCpf] = useState('');
  const [supplierRepRole, setSupplierRepRole] = useState('Representante Legal / Sócio-Administrador');
  const [issueCityDate, setIssueCityDate] = useState(`Colíder - MT, ${todayLong}`);
  const [customObservations, setCustomObservations] = useState(
    'Declaramos, por ser expressão da verdade, que todos os valores referentes às notas fiscais e guias de recebimento emitidas neste contrato foram devidamente quitados, nada mais havendo a cobrar ou reclamar em juízo ou fora dele.'
  );
  const [showStampBox, setShowStampBox] = useState(true);
  const [autoCompleteContract, setAutoCompleteContract] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const hasRecordedRef = useRef(false);

  if (!isOpen) return null;

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    const parts = dateStr.split('T')[0].split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return new Date(dateStr).toLocaleDateString('pt-BR');
  };

  const paidInvoices = Array.from(
    new Set(
      (consumptionStatements || [])
        .map((st: any) => String(st.invoice_number || '').trim())
        .filter(Boolean)
    )
  );

  const printDeclarationInIsolatedWindow = () => {
    const element = document.getElementById('settlement-declaration-printable');
    if (!element) {
      window.print();
      return;
    }

    const printWindow = window.open('', '_blank', 'width=900,height=1000');
    if (!printWindow) {
      window.print();
      return;
    }

    const styles = Array.from(document.styleSheets)
      .map(sheet => {
        try {
          return Array.from(sheet.cssRules).map(rule => rule.cssText).join('');
        } catch {
          return '';
        }
      })
      .join('\n');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="pt-BR">
        <head>
          <meta charset="UTF-8" />
          <base href="${window.location.origin}/" />
          <title>Declaração de Quitação de Débitos - ${supplierLegalName || contract.supplierName}</title>
          <style>${styles}</style>
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              background: #ffffff !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            #settlement-declaration-printable {
              margin: 0 auto !important;
              padding: 10mm !important;
              box-shadow: none !important;
              border: none !important;
              width: 100% !important;
              max-width: 210mm !important;
              min-height: auto !important;
            }
            .no-print { display: none !important; }
          </style>
        </head>
        <body onload="setTimeout(() => { window.print(); window.close(); }, 500)">
          <div id="settlement-declaration-printable" class="${element.className}">
            ${element.innerHTML}
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleDownloadPdf = async () => {
    setIsProcessing(true);
    try {
      // 1. Gerar PDF via html2pdf com o DOM estável antes de recarregar o contrato no pai
      const element = document.getElementById('settlement-declaration-printable');
      if (element && (window as any).html2pdf) {
        await (window as any).html2pdf().set({
          margin: [8, 8, 8, 8],
          filename: `Declaracao_Quitacao_Debitos_${contract.number.replace(/[\/\\:]/g, '-')}.pdf`,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, logging: false },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
          pagebreak: {
            mode: ['avoid-all', 'css', 'legacy'],
            avoid: ['tr', '.avoid-break', 'tfoot', 'thead']
          }
        }).from(element).save();
      } else {
        printDeclarationInIsolatedWindow();
      }

      // 2. Gravar evento de quitação e atualizar status do contrato
      await recordSettlementEvent();
    } catch (e: any) {
      console.error('Erro ao gerar PDF da quitação:', e);
      alert('Erro ao gerar PDF: ' + e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePrint = async () => {
    setIsProcessing(true);
    try {
      printDeclarationInIsolatedWindow();
      await recordSettlementEvent();
    } finally {
      setIsProcessing(false);
    }
  };

  const recordSettlementEvent = async () => {
    if (hasRecordedRef.current) return;
    hasRecordedRef.current = true;
    try {
      if (autoCompleteContract && contract.status !== ContractStatus.COMPLETED) {
        await supabase
          .from('contracts')
          .update({ status: ContractStatus.COMPLETED })
          .eq('id', contract.id);
      }

      const localDateStr = new Date().toLocaleDateString('sv-SE');
      await supabase.from('contract_events').insert({
        contract_id: contract.id,
        type: 'QUITACAO',
        description: `Emissão da Declaração de Quitação de Débitos pela empresa ${supplierLegalName || contract.supplierName} — Contrato ${contract.number}`,
        value: stats.totalSpent,
        responsible: supplierRepName || supplierLegalName || contract.supplierName,
        date: `${localDateStr}T12:00:00.000Z`
      });

      if (onDeclarationEmitted) {
        onDeclarationEmitted();
      }
    } catch (error) {
      hasRecordedRef.current = false;
      console.warn('Erro ao registrar histórico de quitação:', error);
    }
  };

  const displayCompanyName = supplierLegalName || contract.supplierFullName || contract.supplierName;
  const displayCompanyCnpj = supplierCnpj || contract.supplierCnpj || '___.___.___/____-__';

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 md:p-6 bg-gray-950/60 backdrop-blur-md animate-in fade-in duration-300">
      <div className="bg-white rounded-[2.5rem] w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col relative z-[9999] shadow-2xl border border-gray-100">

        {/* Modal Header */}
        <div className="p-6 md:p-8 bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-800 text-white flex flex-wrap justify-between items-center gap-4 shadow-lg no-print">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-white/15 backdrop-blur-md rounded-2xl border border-white/20">
              <Award size={30} className="text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 bg-amber-400 text-emerald-950 text-[9px] font-black uppercase rounded-full tracking-wider">
                  Emitida pela Empresa Fornecedora
                </span>
                <h3 className="text-xl md:text-2xl font-black uppercase tracking-tight">
                  Declaração de Quitação de Débitos
                </h3>
              </div>
              <p className="text-xs font-bold text-emerald-100 uppercase opacity-90 mt-0.5">
                Emitente: {displayCompanyName} • Contrato {contract.number}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex bg-emerald-900/50 p-1 rounded-xl border border-emerald-600/40 mr-2">
              <button
                onClick={() => setActiveTab('preview')}
                className={`px-4 py-2 rounded-lg text-xs font-black uppercase transition-all ${activeTab === 'preview' ? 'bg-white text-emerald-900 shadow-md' : 'text-emerald-100 hover:text-white'}`}
              >
                Pré-visualizar Documento
              </button>
              <button
                onClick={() => setActiveTab('config')}
                className={`px-4 py-2 rounded-lg text-xs font-black uppercase transition-all ${activeTab === 'config' ? 'bg-white text-emerald-900 shadow-md' : 'text-emerald-100 hover:text-white'}`}
              >
                Dados da Empresa
              </button>
            </div>

            <button
              onClick={onClose}
              className="p-2.5 hover:bg-white/10 rounded-xl transition-colors text-white"
              title="Fechar"
            >
              <X size={22} />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8 bg-gray-100 text-gray-900">

          {/* TAB 1: Configuração dos Dados da Empresa Emitente */}
          {activeTab === 'config' && (
            <div className="max-w-3xl mx-auto space-y-6 bg-white p-8 rounded-3xl border border-gray-200 shadow-sm animate-in fade-in">
              <div>
                <h4 className="text-base font-black text-gray-900 uppercase flex items-center gap-2">
                  <Building2 size={18} className="text-emerald-600" /> Dados da Empresa Emitente (Contratada)
                </h4>
                <p className="text-xs text-gray-500 font-medium mt-1">
                  A Declaração de Quitação de Débitos é emitida pela empresa fornecedora em favor do CDCE da escola. Ajuste os dados do emitente e do representante legal abaixo, se necessário.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-xs font-black text-gray-700 uppercase">Razão Social da Empresa Emitente</label>
                  <input
                    type="text"
                    value={supplierLegalName}
                    onChange={(e) => setSupplierLegalName(e.target.value.toUpperCase())}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs uppercase outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black text-gray-700 uppercase">CNPJ da Empresa</label>
                  <input
                    type="text"
                    placeholder="00.000.000/0001-00"
                    value={supplierCnpj}
                    onChange={(e) => setSupplierCnpj(e.target.value)}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black text-gray-700 uppercase">Endereço / Cidade da Empresa</label>
                  <input
                    type="text"
                    placeholder="Rua..., Bairro..., Cidade - MT"
                    value={supplierAddress}
                    onChange={(e) => setSupplierAddress(e.target.value)}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-xs font-black text-gray-700 uppercase">Telefone / E-mail da Empresa</label>
                  <input
                    type="text"
                    placeholder="(66) 0000-0000 • email@empresa.com.br"
                    value={supplierContact}
                    onChange={(e) => setSupplierContact(e.target.value)}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black text-gray-700 uppercase">Nome do Representante Legal</label>
                  <input
                    type="text"
                    placeholder="Nome completo de quem assina pela empresa"
                    value={supplierRepName}
                    onChange={(e) => setSupplierRepName(e.target.value.toUpperCase())}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs uppercase outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black text-gray-700 uppercase">CPF do Representante Legal</label>
                  <input
                    type="text"
                    placeholder="000.000.000-00"
                    value={supplierRepCpf}
                    onChange={(e) => setSupplierRepCpf(e.target.value)}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black text-gray-700 uppercase">Cargo / Qualificação do Signatário</label>
                  <input
                    type="text"
                    value={supplierRepRole}
                    onChange={(e) => setSupplierRepRole(e.target.value)}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black text-gray-700 uppercase">Localidade e Data da Declaração</label>
                  <input
                    type="text"
                    value={issueCityDate}
                    onChange={(e) => setIssueCityDate(e.target.value)}
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-bold text-xs outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-black text-gray-700 uppercase">Declaração Complementar / Observações</label>
                <textarea
                  rows={3}
                  value={customObservations}
                  onChange={(e) => setCustomObservations(e.target.value)}
                  className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl font-medium text-xs outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500 resize-none"
                />
              </div>

              <div className="pt-3 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-2.5">
                  <label className="flex items-center gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showStampBox}
                      onChange={(e) => setShowStampBox(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded accent-emerald-600 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-gray-700">Exibir espaço reservado para Carimbo CNPJ da empresa</span>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoCompleteContract}
                      onChange={(e) => setAutoCompleteContract(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded accent-emerald-600 cursor-pointer"
                    />
                    <div>
                      <p className="text-xs font-black text-gray-800 uppercase">Atualizar status do contrato para "CONCLUÍDO"</p>
                      <p className="text-[10px] text-gray-500 font-medium">Marca formalmente o contrato como encerrado no sistema após emissão.</p>
                    </div>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className="px-6 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase hover:bg-emerald-700 transition-all flex items-center justify-center gap-2 shrink-0"
                >
                  <CheckCircle2 size={16} /> Ver Pré-visualização A4
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: Visualização A4 Oficial Imprimível */}
          {activeTab === 'preview' && (
            <div className="space-y-6">

              {/* Barra de Ações Rápidas no topo da prévia */}
              <div className="max-w-[210mm] mx-auto flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-gray-200 shadow-sm no-print">
                <div className="flex items-center gap-2 text-xs font-bold text-gray-600">
                  <FileText size={16} className="text-emerald-600 shrink-0" />
                  <span>Modelo pronto para impressão, assinatura e carimbo da empresa fornecedora ({displayCompanyName}).</span>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    onClick={handlePrint}
                    disabled={isProcessing}
                    className="px-4 py-2 bg-gray-900 text-white rounded-xl text-xs font-black uppercase flex items-center gap-2 hover:bg-black transition-all shadow-md active:scale-95 disabled:opacity-50"
                  >
                    <Printer size={15} /> Imprimir
                  </button>

                  <button
                    onClick={handleDownloadPdf}
                    disabled={isProcessing}
                    className="px-5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-black uppercase flex items-center gap-2 hover:bg-emerald-700 transition-all shadow-md active:scale-95 disabled:opacity-50"
                  >
                    <Download size={15} /> {isProcessing ? 'Gerando...' : 'Baixar PDF'}
                  </button>
                </div>
              </div>

              {/* DOCUMENTO OFICIAL A4 — EMITIDO PELA EMPRESA FORNECEDORA */}
              <div
                id="settlement-declaration-printable"
                className="bg-white p-8 md:p-10 shadow-xl border border-gray-200 mx-auto max-w-[210mm] min-h-[274mm] text-gray-900 font-sans flex flex-col justify-between"
                style={{ fontFamily: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}
              >
                <div>
                  {/* Cabeçalho da Empresa Emitente */}
                  <div className="flex items-start justify-between border-b-2 border-gray-900 pb-5 mb-6 gap-4">
                    <div className="space-y-0.5">
                      <p className="text-[8px] font-black uppercase tracking-widest text-gray-400">
                        Empresa Emitente / Contratada
                      </p>
                      <h2 className="text-[15px] font-black uppercase tracking-tight text-gray-950 leading-tight">
                        {displayCompanyName}
                      </h2>
                      <p className="text-[10px] font-bold text-gray-700 uppercase">
                        CNPJ: {displayCompanyCnpj}
                      </p>
                      {supplierAddress && (
                        <p className="text-[8.5px] font-medium text-gray-500 uppercase">
                          {supplierAddress}
                        </p>
                      )}
                      {supplierContact && (
                        <p className="text-[8px] font-medium text-gray-500">
                          {supplierContact}
                        </p>
                      )}
                    </div>

                    <div className="text-right pl-4 border-l border-gray-200 shrink-0">
                      <span className="inline-block px-2.5 py-1 bg-emerald-100 text-emerald-800 text-[8px] font-black uppercase tracking-widest rounded-md mb-1">
                        Quitação Integral
                      </span>
                      <p className="text-[8.5px] font-black text-gray-400 uppercase">Referência Contratual</p>
                      <p className="text-xs font-black text-gray-900">Contrato nº {contract.number}</p>
                    </div>
                  </div>

                  {/* Título do Documento */}
                  <div className="text-center my-6">
                    <h1 className="text-base font-black uppercase tracking-wider text-gray-950 border-b border-t border-gray-300 py-2 inline-block px-8">
                      DECLARAÇÃO DE QUITAÇÃO DE DÉBITOS
                    </h1>
                    <p className="text-[9px] font-bold uppercase tracking-widest text-gray-500 mt-1.5">
                      Termo de Quitação Plena, Geral e Irrevogável de Obrigações Financeiras
                    </p>
                  </div>

                  {/* Quadro de Qualificação das Partes */}
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 mb-6 text-[9.5px] space-y-2.5">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <span className="font-black text-gray-500 uppercase text-[8.5px]">Declarante / Credora (Empresa Fornecedora):</span>
                        <p className="font-bold text-gray-900 uppercase">{displayCompanyName}</p>
                        <p className="text-[8.5px] text-gray-600 font-semibold">CNPJ: {displayCompanyCnpj}</p>
                      </div>
                      <div>
                        <span className="font-black text-gray-500 uppercase text-[8.5px]">Favorecida / Contratante (Unidade Escolar):</span>
                        <p className="font-bold text-gray-900 uppercase">CDCE DA E.E. CÍVICO-MILITAR ANDRÉ ANTÔNIO MAGGI</p>
                        <p className="text-[8.5px] text-gray-600 font-semibold">CNPJ: 11.906.357/0001-50 • Colíder - MT</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-4 pt-2 border-t border-gray-200">
                      <div>
                        <span className="font-black text-gray-500 uppercase text-[8.5px]">Contrato Administrativo:</span>
                        <p className="font-bold text-gray-900">Nº {contract.number}</p>
                      </div>
                      <div>
                        <span className="font-black text-gray-500 uppercase text-[8.5px]">Modalidade / Tipo:</span>
                        <p className="font-bold text-gray-900 uppercase">{contract.type}</p>
                      </div>
                      <div>
                        <span className="font-black text-gray-500 uppercase text-[8.5px]">Vigência do Contrato:</span>
                        <p className="font-bold text-gray-900">{formatDate(contract.startDate)} a {formatDate(contract.endDate)}</p>
                      </div>
                    </div>
                  </div>

                  {/* Texto Legal da Declaração (Emitida pela Empresa) */}
                  <div className="space-y-3.5 text-justify text-[10.5px] leading-relaxed text-gray-800">
                    <p>
                      A empresa <strong>{displayCompanyName}</strong>, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº <strong>{displayCompanyCnpj}</strong>
                      {supplierAddress ? `, com sede em ${supplierAddress}` : ''}, neste ato devidamente representada por seu(sua) {supplierRepRole || 'Representante Legal'}
                      {supplierRepName ? <>, Sr(a). <strong>{supplierRepName}</strong></> : ''}
                      {supplierRepCpf ? <>, inscrito(a) no CPF sob o nº <strong>{supplierRepCpf}</strong></> : ''}, <strong>DECLARA</strong>, sob as penas da lei e para todos os fins de direito e prestação de contas junto à SEDUC/MT, FNDE/PNAE e demais órgãos de controle, ao <strong>CONSELHO DELIBERATIVO DA COMUNIDADE ESCOLAR (CDCE) DA ESCOLA ESTADUAL CÍVICO-MILITAR ANDRÉ ANTÔNIO MAGGI</strong>, inscrito no CNPJ sob o nº <strong>11.906.357/0001-50</strong>, sediado na Rua Borba Gato, nº 80, Setor Oeste, Colíder - MT, que:
                    </p>

                    <p>
                      <strong>1. RECEBIMENTO INTEGRAL DOS VALORES:</strong> Recebeu integralmente da Unidade Contratante (CDCE da Escola Estadual Cívico-Militar André Antônio Maggi) todos os valores referentes ao fornecimento de gêneros alimentícios executados no âmbito do <strong>Contrato nº {contract.number}</strong>, totalizando o montante efetivamente liquidado e pago de <strong>R$ {stats.totalSpent.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>, correspondente às <strong>{paymentGuides.length} guia(s) de recebimento</strong> e <strong>{consumptionStatements.length} extrato(s) de consumo</strong> faturados e quitados.
                    </p>

                    <p>
                      <strong>2. INEXISTÊNCIA DE DÉBITOS OU PENDÊNCIAS:</strong> Todas as notas fiscais, faturas e guias de recebimento decorrentes da execução do referido contrato foram integralmente pagas e liquidadas, <strong>não restando qualquer débito, saldo a receber, juros, multa, atualização monetária ou obrigação pecuniária residual</strong> por parte do CDCE / Escola Estadual Cívico-Militar André Antônio Maggi perante esta empresa.
                    </p>

                    <p>
                      <strong>3. QUITAÇÃO PLENA, GERAL E IRREVOGÁVEL:</strong> Em razão do pagamento integral ora reconhecido, esta empresa outorga ao <strong>CDCE DA ESCOLA ESTADUAL CÍVICO-MILITAR ANDRÉ ANTÔNIO MAGGI</strong> a mais <strong>ampla, plena, geral, rasa e irrevogável quitação de débitos</strong> relativamente ao <strong>Contrato nº {contract.number}</strong>, para nada mais reclamar, cobrar ou exigir, a qualquer tempo e sob qualquer título, dando por definitivamente encerradas as obrigações financeiras pactuadas.
                    </p>

                    {customObservations && (
                      <p className="p-3 bg-gray-50 border-l-4 border-emerald-600 rounded-r-lg text-[9.5px] italic text-gray-700">
                        {customObservations}
                      </p>
                    )}
                  </div>

                  {/* Quadro Demonstrativo Resumo */}
                  <div className="my-5 border border-gray-200 rounded-xl overflow-hidden text-[9px]">
                    <div className="bg-gray-100 px-4 py-2 font-black uppercase text-gray-700 border-b border-gray-200 flex justify-between items-center">
                      <span>Demonstrativo Consolidado dos Valores Quitados</span>
                      <span className="text-emerald-700 font-bold">100% Quitado</span>
                    </div>
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-gray-50 text-[8px] font-black text-gray-500 uppercase border-b border-gray-200">
                          <th className="px-4 py-2">Valor Global Contratado</th>
                          <th className="px-4 py-2 text-center">Valor Total Recebido</th>
                          <th className="px-4 py-2 text-center">Guias Atendidas</th>
                          <th className="px-4 py-2 text-center">Extratos Quitados</th>
                          <th className="px-4 py-2 text-right">Saldo Devedor do CDCE</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="font-bold text-gray-800">
                          <td className="px-4 py-2.5">R$ {stats.totalValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td className="px-4 py-2.5 text-center text-emerald-700 font-black">R$ {stats.totalSpent.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td className="px-4 py-2.5 text-center">{paymentGuides.length} guias</td>
                          <td className="px-4 py-2.5 text-center">{consumptionStatements.length} extratos</td>
                          <td className="px-4 py-2.5 text-right font-black text-emerald-700">R$ 0,00 (Quitado)</td>
                        </tr>
                      </tbody>
                    </table>
                    {paidInvoices.length > 0 && (
                      <div className="px-4 py-2 bg-gray-50/70 border-t border-gray-200 text-[8.5px] text-gray-600">
                        <span className="font-black uppercase text-gray-700">Notas Fiscais Liquidadas: </span>
                        <span className="font-semibold">{paidInvoices.join(', ')}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Bloco de Local, Data e Assinatura Exclusiva da Empresa Emitente */}
                <div className="pt-4 mt-4 avoid-break">
                  <p className="text-center font-bold text-gray-800 text-[10px] mb-12">
                    {issueCityDate.replace(/\.+$/, '')}.
                  </p>

                  <div className={`flex items-end ${showStampBox ? 'justify-between gap-8' : 'justify-center'} px-4`}>
                    {/* Assinatura do Representante Legal da Empresa */}
                    <div className={`flex flex-col items-center text-center text-[9px] ${showStampBox ? 'flex-1 max-w-[340px]' : 'w-[340px]'}`}>
                      <div className="w-full border-t border-gray-900 mb-2"></div>
                      <p className="font-black text-gray-900 uppercase">{displayCompanyName}</p>
                      <p className="font-bold text-gray-700 uppercase">CNPJ: {displayCompanyCnpj}</p>
                      {supplierRepName ? (
                        <p className="font-semibold text-gray-600 uppercase mt-0.5">
                          {supplierRepName}{supplierRepCpf ? ` • CPF: ${supplierRepCpf}` : ''}
                        </p>
                      ) : (
                        <p className="font-medium text-gray-500 uppercase mt-0.5">{supplierRepRole}</p>
                      )}
                      {supplierRepName && (
                        <p className="text-[8px] text-gray-500 uppercase">{supplierRepRole}</p>
                      )}
                    </div>

                    {/* Espaço para Carimbo do CNPJ da Empresa */}
                    {showStampBox && (
                      <div className="w-48 h-24 border border-dashed border-gray-400 rounded-lg flex flex-col items-center justify-center text-center p-2 text-gray-400 shrink-0">
                        <span className="text-[8px] font-black uppercase tracking-wider">Carimbo do CNPJ</span>
                        <span className="text-[7px] font-medium mt-0.5">Empresa Emitente</span>
                      </div>
                    )}
                  </div>
                </div>

              </div>

            </div>
          )}

        </div>

      </div>
    </div>
  );
};

export default SettlementDeclarationModal;
