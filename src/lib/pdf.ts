"use client";

import type { DocumentData, Locale } from "@/types/document";
import { calculateTotals, formatMoney } from "@/lib/utils";

export async function exportDocumentToPdf(
  element: HTMLElement,
  data: DocumentData,
  locale: Locale,
): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ]);
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = await Promise.race([
      html2canvas(element, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      }),
      new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error("Document rendering timed out")), 15_000),
      ),
    ]);
  } catch (error) {
    console.warn("Using PDF text fallback", error);
  }

  if (canvas) {
    const image = canvas.toDataURL("image/jpeg", 0.95);
    const width = pdf.internal.pageSize.getWidth();
    const height = pdf.internal.pageSize.getHeight();
    pdf.addImage(image, "JPEG", 0, 0, width, height, undefined, "FAST");
  } else {
    const width = pdf.internal.pageSize.getWidth();
    const totals = calculateTotals(data);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(18);
    pdf.text(data.number, 20, 25);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(12);
    pdf.text(`${data.sender.name || "Qabdh"} — ${data.type}`, 20, 40);
    pdf.text(`Client: ${data.client.name || "-"}`, 20, 52);
    data.items.slice(0, 20).forEach((item, index) => {
      pdf.text(`${index + 1}. ${item.description}`, 20, 68 + index * 10);
    });
    pdf.text(`Total: ${formatMoney(totals.total, data.currency, locale)}`, 20, 260);
    pdf.text(`Page width: ${width} mm`, 20, 272);
  }
  const totals = calculateTotals(data);
  pdf.setProperties({
    title: `${data.number} - ${formatMoney(totals.total, data.currency, locale)}`,
    subject: data.type,
    creator: "Qabdh",
  });
  const blob = pdf.output("blob");
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = `${data.number}.pdf`;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 30_000);
}

