function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export interface InvoicePdfInput {
  invoiceNumber: string;
  issuedAt: string;
  customerName: string;
  customerEmail: string;
  planTier: string;
  billingCycle: string;
  amountPaise: number;
  currency: string;
  paymentId: string;
  orderId: string;
  method: string;
  status: string;
  provider: string;
}

/**
 * Generates a valid single-page GST-style invoice PDF using raw PDF 1.4 objects
 * (zero external dependencies, zero attack surface).
 */
export function buildInvoicePdfBuffer(input: InvoicePdfInput): Buffer {
  const totalInr = input.amountPaise / 100;
  const baseInr = Math.round((totalInr / 1.18) * 100) / 100;
  const gstInr = Math.round((totalInr - baseInr) * 100) / 100;
  const cgst = Math.round((gstInr / 2) * 100) / 100;
  const sgst = Math.round((gstInr - cgst) * 100) / 100;

  const lines: Array<{ text: string; size: number; y: number; bold?: boolean }> = [
    { text: 'MENUBASE — TAX INVOICE (GST)', size: 18, y: 760, bold: true },
    { text: `Invoice No: ${input.invoiceNumber}`, size: 11, y: 730 },
    { text: `Date: ${new Date(input.issuedAt).toISOString().slice(0, 10)}`, size: 11, y: 714 },
    { text: `Status: ${input.status.toUpperCase()} (${input.provider})`, size: 11, y: 698 },
    { text: '------------------------------------------------------------------', size: 10, y: 676 },
    { text: 'Billed To:', size: 11, y: 654, bold: true },
    { text: input.customerName || 'Kitchen Operator', size: 11, y: 638 },
    { text: input.customerEmail, size: 11, y: 622 },
    { text: '------------------------------------------------------------------', size: 10, y: 600 },
    { text: 'Description', size: 11, y: 578, bold: true },
    {
      text: `MenuBase ${input.planTier.toUpperCase()} Subscription (${input.billingCycle})`,
      size: 11,
      y: 558,
    },
    { text: `Taxable Value: INR ${baseInr.toFixed(2)}`, size: 11, y: 526 },
    { text: `CGST (9%): INR ${cgst.toFixed(2)}`, size: 11, y: 510 },
    { text: `SGST (9%): INR ${sgst.toFixed(2)}`, size: 11, y: 494 },
    { text: `TOTAL PAID (incl. 18% GST): INR ${totalInr.toFixed(2)}`, size: 13, y: 468, bold: true },
    { text: '------------------------------------------------------------------', size: 10, y: 446 },
    { text: `Payment Method: ${input.method.toUpperCase()}`, size: 10, y: 424 },
    { text: `Razorpay Payment ID: ${input.paymentId || 'N/A'}`, size: 10, y: 408 },
    { text: `Razorpay Order ID: ${input.orderId || 'N/A'}`, size: 10, y: 392 },
    {
      text: 'Thank you for running your kitchen menus on MenuBase.',
      size: 10,
      y: 350,
    },
  ];

  const streamBody = lines
    .map((l) => {
      const font = l.bold ? '/F2' : '/F1';
      return `BT ${font} ${l.size} Tf 50 ${l.y} Td (${escapePdfText(l.text)}) Tj ET`;
    })
    .join('\n');

  const objects: string[] = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(streamBody, 'utf8')} >> stream\n${streamBody}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj}\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
