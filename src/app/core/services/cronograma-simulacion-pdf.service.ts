import { Injectable } from '@angular/core';
import { DatePipe } from '@angular/common';
import jsPDF from 'jspdf';
import { CuotaSimulada } from '../utils/financiero.helper';

export interface SimulacionPdfData {
  clienteNombre?: string;
  tipoDocumento?: string;
  numeroDocumento?: string;
  tipoCreditoNombre?: string;
  monedaSimbolo?: string;
  montoSolicitado: number;
  plazoMeses: number;
  periodoGracia?: number;
  tasaMensual: number;
  fechaDesembolso?: string | Date;
  montoTotalPagar: number;
  interesTotal: number;
  cuotas: CuotaSimulada[];
}

@Injectable({ providedIn: 'root' })
export class CronogramaSimulacionPdfService {
  private datePipe = new DatePipe('es-PE');

  private fmtMoney(val: any, simbolo = 'S/'): string {
    const n = Number(val);
    if (isNaN(n)) return `${simbolo} 0.00`;
    return `${simbolo} ${n.toLocaleString('es-PE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }

  private fmtDate(val: any): string {
    if (!val) return '—';
    try {
      const d = val instanceof Date ? val : new Date(val);
      if (isNaN(d.getTime())) return String(val);
      return this.datePipe.transform(d, 'dd/MM/yyyy') || '—';
    } catch {
      return String(val);
    }
  }

  private async getLogoDataUrl(): Promise<string> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width || 159;
        canvas.height = img.height || 72;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        } else {
          resolve('');
        }
      };
      img.onerror = () => resolve('');
      img.src = '/logo/logo-red.svg';
    });
  }

  async generarPdfBlob(data: SimulacionPdfData): Promise<Blob> {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = 210;
    const pageH = 297;
    const margin = 14;
    const contentW = W - margin * 2;
    const simbolo = data.monedaSimbolo || 'S/';

    const RED: [number, number, number] = [185, 28, 28];
    const DARK: [number, number, number] = [15, 23, 42];
    const GRAY: [number, number, number] = [100, 116, 139];
    const LGRAY: [number, number, number] = [248, 250, 252];
    const BORDER: [number, number, number] = [226, 232, 240];

    // ── Encabezado ────────────────────────────────────────────────────────────
    const logoUrl = await this.getLogoDataUrl();
    if (logoUrl) {
      doc.addImage(logoUrl, 'PNG', margin, 12, 34, 15);
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(...RED);
      doc.text('INFINYCAPITAL', margin, 21);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...DARK);
    doc.text('SIMULACIÓN DE CRONOGRAMA DE PAGOS', W - margin, 18, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...GRAY);
    const fechaEmision = this.datePipe.transform(new Date(), 'dd/MM/yyyy HH:mm') || '';
    doc.text(`Emitido el: ${fechaEmision}`, W - margin, 24, { align: 'right' });

    doc.setDrawColor(...RED);
    doc.setLineWidth(0.6);
    doc.line(margin, 30, W - margin, 30);

    let y = 36;

    // ── Datos del Solicitante y Condiciones del Crédito ──────────────────────
    doc.setFillColor(...LGRAY);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentW, 24, 2, 2, 'FD');

    const col1X = margin + 4;
    const col2X = margin + contentW / 2 + 4;

    doc.setFontSize(8);
    doc.setTextColor(...GRAY);
    doc.setFont('helvetica', 'bold');
    doc.text('SOLICITANTE:', col1X, y + 6);
    doc.text('DOCUMENTO:', col1X, y + 12);
    doc.text('TIPO DE CRÉDITO:', col1X, y + 18);

    doc.text('MONTO SOLICITADO:', col2X, y + 6);
    doc.text('FECHA DESEMBOLSO:', col2X, y + 12);
    doc.text('PERÍODO DE GRACIA:', col2X, y + 18);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...DARK);
    const nombre = (data.clienteNombre || 'Cliente / Simulación').trim();
    doc.text(nombre.length > 34 ? nombre.substring(0, 34) + '...' : nombre, col1X + 30, y + 6);

    const docTexto = data.numeroDocumento
      ? `${data.tipoDocumento || 'DOC'}: ${data.numeroDocumento}`
      : 'No especificado';
    doc.text(docTexto, col1X + 30, y + 12);

    const tipoCred = data.tipoCreditoNombre || 'Crédito';
    doc.text(tipoCred.length > 32 ? tipoCred.substring(0, 32) + '...' : tipoCred, col1X + 30, y + 18);

    doc.setFont('helvetica', 'bold');
    doc.text(this.fmtMoney(data.montoSolicitado, simbolo), col2X + 36, y + 6);
    doc.setFont('helvetica', 'normal');
    doc.text(
      data.fechaDesembolso ? this.fmtDate(data.fechaDesembolso) : this.fmtDate(new Date()),
      col2X + 36,
      y + 12
    );
    doc.text(`${data.periodoGracia || 0} mes(es)`, col2X + 36, y + 18);

    y += 30;

    // ── Tarjetas de Resumen ───────────────────────────────────────────────────
    const cardGap = 4;
    const cardW = (contentW - cardGap * 3) / 4;
    const cardH = 16;

    const cards = [
      { label: 'MONTO TOTAL A PAGAR', value: this.fmtMoney(data.montoTotalPagar, simbolo), color: RED },
      { label: 'INTERÉS TOTAL', value: this.fmtMoney(data.interesTotal, simbolo), color: RED },
      { label: 'TASA MENSUAL (TEM)', value: `${data.tasaMensual}%`, color: DARK },
      { label: 'PLAZO', value: `${data.plazoMeses} meses`, color: DARK }
    ];

    cards.forEach((card, idx) => {
      const cx = margin + idx * (cardW + cardGap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.3);
      doc.roundedRect(cx, y, cardW, cardH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(...GRAY);
      doc.text(card.label, cx + 3, y + 5.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...card.color);
      doc.text(card.value, cx + 3, y + 12.5);
    });

    y += cardH + 8;

    // ── Tabla de Cronograma de Pagos ──────────────────────────────────────────
    const cols: { label: string; x: number; w: number; align: 'left' | 'center' | 'right' }[] = [
      { label: 'N°', x: margin, w: 16, align: 'center' },
      { label: 'FECHA', x: margin + 16, w: 32, align: 'center' },
      { label: 'CAPITAL', x: margin + 48, w: 34, align: 'right' },
      { label: 'INTERÉS', x: margin + 82, w: 32, align: 'right' },
      { label: 'CUOTA MENSUAL', x: margin + 114, w: 35, align: 'right' },
      { label: 'SALDO', x: margin + 149, w: 33, align: 'right' }
    ];

    const drawTableHeader = (yPos: number) => {
      doc.setFillColor(...RED);
      doc.rect(margin, yPos, contentW, 8, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);

      cols.forEach((col) => {
        const textX =
          col.align === 'center'
            ? col.x + col.w / 2
            : col.align === 'right'
            ? col.x + col.w - 3
            : col.x + 3;
        doc.text(col.label, textX, yPos + 5.3, { align: col.align });
      });
    };

    drawTableHeader(y);
    y += 8;

    const rowH = 7;
    const bottomLimit = pageH - 22;

    let sumCapital = 0;
    let sumInteres = 0;
    let sumTotal = 0;

    data.cuotas.forEach((cuota, index) => {
      if (y + rowH > bottomLimit) {
        doc.addPage();
        y = 18;
        drawTableHeader(y);
        y += 8;
      }

      if (index % 2 === 1) {
        doc.setFillColor(...LGRAY);
        doc.rect(margin, y, contentW, rowH, 'F');
      }

      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowH, W - margin, y + rowH);

      const esGracia = cuota.capital === 0 && data.periodoGracia && cuota.numero <= data.periodoGracia;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...DARK);

      const numText = esGracia ? `${cuota.numero} (Gracia)` : `${cuota.numero}`;
      doc.text(numText, cols[0].x + cols[0].w / 2, y + 4.8, { align: 'center' });
      doc.text(this.fmtDate(cuota.fecha), cols[1].x + cols[1].w / 2, y + 4.8, { align: 'center' });
      doc.text(this.fmtMoney(cuota.capital, simbolo), cols[2].x + cols[2].w - 3, y + 4.8, { align: 'right' });

      doc.setTextColor(...RED);
      doc.text(this.fmtMoney(cuota.interes, simbolo), cols[3].x + cols[3].w - 3, y + 4.8, { align: 'right' });

      doc.setFont('helvetica', 'bold');
      doc.text(this.fmtMoney(cuota.total, simbolo), cols[4].x + cols[4].w - 3, y + 4.8, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...GRAY);
      doc.text(this.fmtMoney(cuota.saldo, simbolo), cols[5].x + cols[5].w - 3, y + 4.8, { align: 'right' });

      sumCapital += Number(cuota.capital) || 0;
      sumInteres += Number(cuota.interes) || 0;
      sumTotal += Number(cuota.total) || 0;

      y += rowH;
    });

    // ── Fila de Totales ───────────────────────────────────────────────────────
    if (y + 9 > bottomLimit) {
      doc.addPage();
      y = 18;
    }

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 8.5, 'F');
    doc.setDrawColor(...RED);
    doc.setLineWidth(0.4);
    doc.line(margin, y, W - margin, y);
    doc.line(margin, y + 8.5, W - margin, y + 8.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...DARK);
    doc.text('TOTALES', cols[0].x + 3, y + 5.6);
    doc.text(this.fmtMoney(sumCapital, simbolo), cols[2].x + cols[2].w - 3, y + 5.6, { align: 'right' });

    doc.setTextColor(...RED);
    doc.text(this.fmtMoney(sumInteres, simbolo), cols[3].x + cols[3].w - 3, y + 5.6, { align: 'right' });
    doc.text(this.fmtMoney(sumTotal, simbolo), cols[4].x + cols[4].w - 3, y + 5.6, { align: 'right' });

    doc.setTextColor(...DARK);
    doc.text(this.fmtMoney(0, simbolo), cols[5].x + cols[5].w - 3, y + 5.6, { align: 'right' });

    // ── Pie de Página en todas las páginas ────────────────────────────────────
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...GRAY);
      doc.text(
        'Documento referencial de simulación. Las fechas y montos finales están sujetos a aprobación y fecha real de desembolso.',
        margin,
        pageH - 10
      );
      doc.text(`Página ${i} de ${totalPages}`, W - margin, pageH - 10, { align: 'right' });
    }

    return doc.output('blob');
  }
}
