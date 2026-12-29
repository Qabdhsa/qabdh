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

  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: "#ffffff",
    logging: false,
  });
  const image = canvas.toDataURL("image/jpeg", 0.95);
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  pdf.addImage(image, "JPEG", 0, 0, width, height, undefined, "FAST");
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

