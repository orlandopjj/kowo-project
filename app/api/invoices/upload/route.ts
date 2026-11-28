import { NextRequest, NextResponse } from "next/server";
import { XMLParser } from "fast-xml-parser";


const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
});

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const uploaded = formData.get("file") ?? formData.get("files");

    if (!uploaded || !(uploaded instanceof File)) {
      return NextResponse.json(
        { error: "Envia un archivo XML en el campo 'file'." },
        { status: 400 }
      );
    }

    const fileName = uploaded.name.toLowerCase();
    const isXmlMime =
      uploaded.type === "text/xml" || uploaded.type === "application/xml";

    if (!fileName.endsWith(".xml") && !isXmlMime) {
      return NextResponse.json(
        { error: "El archivo debe tener extension .xml o tipo MIME XML." },
        { status: 400 }
      );
    }

    if (uploaded.size === 0 || uploaded.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "El archivo esta vacio o supera el limite de 2 MB." },
        { status: 400 }
      );
    }

    const rawXml = await uploaded.text();
    const parsed = parser.parse(rawXml);

    const comprobante = parsed?.Comprobante;
    if (!comprobante || typeof comprobante !== "object") {
      return NextResponse.json(
        { error: "No se encontro el nodo Comprobante en el XML." },
        { status: 400 }
      );
    }

    const emisor = comprobante.Emisor ?? {};
    const receptor = comprobante.Receptor ?? {};
    const timbre = comprobante.Complemento?.TimbreFiscalDigital ?? {};

    const conceptos = toArray(comprobante.Conceptos?.Concepto).map(
      (item: Record<string, unknown>) => ({
        claveProdServ: String(item["@_ClaveProdServ"] ?? ""),
        cantidad: Number(item["@_Cantidad"] ?? 0),
        descripcion: String(item["@_Descripcion"] ?? ""),
        valorUnitario: Number(item["@_ValorUnitario"] ?? 0),
        importe: Number(item["@_Importe"] ?? 0),
      })
    );

    const metodoPago = String(comprobante["@_MetodoPago"] ?? "");

    const invoice = {
      fileName: uploaded.name,
      uuid: timbre["@_UUID"] ? String(timbre["@_UUID"]) : null,
      fechaTimbrado: timbre["@_FechaTimbrado"]
        ? String(timbre["@_FechaTimbrado"])
        : null,
      version: String(comprobante["@_Version"] ?? ""),
      serie: String(comprobante["@_Serie"] ?? ""),
      folio: String(comprobante["@_Folio"] ?? ""),
      fecha: String(comprobante["@_Fecha"] ?? ""),
      moneda: String(comprobante["@_Moneda"] ?? "MXN"),
      subtotal: Number(comprobante["@_SubTotal"] ?? 0),
      total: Number(comprobante["@_Total"] ?? 0),
      metodoPago,
      formaPago: String(comprobante["@_FormaPago"] ?? ""),
      requiereRep: metodoPago === "PPD",
      emisor: {
        rfc: String(emisor["@_Rfc"] ?? ""),
        nombre: String(emisor["@_Nombre"] ?? ""),
        regimenFiscal: String(emisor["@_RegimenFiscal"] ?? ""),
      },
      receptor: {
        rfc: String(receptor["@_Rfc"] ?? ""),
        nombre: String(receptor["@_Nombre"] ?? ""),
        usoCfdi: String(receptor["@_UsoCFDI"] ?? ""),
      },
      conceptos,
    };

    if (!invoice.uuid || Number.isNaN(invoice.total) || invoice.total <= 0) {
      return NextResponse.json(
        {
          error:
            "El CFDI no contiene un UUID timbrado valido o un Total mayor a cero.",
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      ok: true,
      invoice,
    });
  } catch (error) {
    console.error("Error al procesar XML:", error);
    return NextResponse.json(
      { error: "Error interno al leer o parsear el archivo XML." },
      { status: 500 }
    );
  }
}
