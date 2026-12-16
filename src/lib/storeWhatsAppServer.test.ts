import { beforeEach, describe, expect, it, vi } from "vitest";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  getStoreWhatsAppNumber,
  resolveWhatsAppNumber,
} from "./storeWhatsAppServer";

vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  getDoc: vi.fn(),
}));

const mockDoc = vi.mocked(doc);
const mockGetDoc = vi.mocked(getDoc);

describe("resolveWhatsAppNumber (#597)", () => {
  it("devolve o número válido removendo espaços nas pontas", () => {
    expect(resolveWhatsAppNumber({ whatsappNumber: "5595984244194" })).toBe(
      "5595984244194"
    );
    expect(
      resolveWhatsAppNumber({ whatsappNumber: "  +55 (95) 98888-7777  " })
    ).toBe("+55 (95) 98888-7777");
  });

  it("devolve undefined quando o campo está ausente ou data não é objeto", () => {
    expect(resolveWhatsAppNumber({})).toBeUndefined();
    expect(resolveWhatsAppNumber({ storeName: "Mix" })).toBeUndefined();
    expect(resolveWhatsAppNumber(undefined)).toBeUndefined();
    expect(resolveWhatsAppNumber(null)).toBeUndefined();
    expect(resolveWhatsAppNumber("5595984244194")).toBeUndefined();
    expect(resolveWhatsAppNumber(5595984244194)).toBeUndefined();
    expect(resolveWhatsAppNumber([])).toBeUndefined();
  });

  it("devolve undefined quando whatsappNumber tem tipo errado", () => {
    expect(resolveWhatsAppNumber({ whatsappNumber: 5595984244194 })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: null })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: undefined })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: true })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: {} })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: ["5595984244194"] })).toBeUndefined();
  });

  it("devolve undefined para string vazia, só espaços ou sem dígitos", () => {
    expect(resolveWhatsAppNumber({ whatsappNumber: "" })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: "   " })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: "\t\n " })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: "---" })).toBeUndefined();
    expect(resolveWhatsAppNumber({ whatsappNumber: "sem numero" })).toBeUndefined();
  });
});

describe("getStoreWhatsAppNumber (#597)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lê settings/general e devolve o whatsappNumber configurado", async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ whatsappNumber: "5595999990000" }),
    } as never);

    await expect(getStoreWhatsAppNumber()).resolves.toBe("5595999990000");
    expect(mockDoc).toHaveBeenCalledWith(db, "settings", "general");
    expect(mockGetDoc).toHaveBeenCalledTimes(1);
  });

  it("devolve undefined quando settings/general não existe", async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    } as never);

    await expect(getStoreWhatsAppNumber()).resolves.toBeUndefined();
  });

  it("devolve undefined quando o campo no documento é inválido ou vazio", async () => {
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ whatsappNumber: "   " }),
    } as never);

    await expect(getStoreWhatsAppNumber()).resolves.toBeUndefined();
  });

  it("nunca lança quando getDoc rejeita (ex.: build CI com credencial dummy)", async () => {
    mockGetDoc.mockRejectedValue(new Error("PERMISSION_DENIED"));

    await expect(getStoreWhatsAppNumber()).resolves.toBeUndefined();
  });

  it("nunca lança quando doc falha de forma síncrona", async () => {
    mockDoc.mockImplementationOnce(() => {
      throw new Error("Firestore indisponível");
    });

    await expect(getStoreWhatsAppNumber()).resolves.toBeUndefined();
  });
});
