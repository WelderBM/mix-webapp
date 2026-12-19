"use client";

import Image from "next/image";
import Link from "next/link";
import { Search, ShoppingCart, Leaf } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCartStore } from "@/store/cartStore";
import { countCartItems } from "@/lib/cart-pricing";

export function NaturaHeader() {
  const { items, isCartOpen, openCart, closeCart } = useCartStore();
  const itemCount = countCartItems(items);

  const cartAction = isCartOpen ? "Fechar carrinho" : "Abrir carrinho";
  const cartLabel = itemCount > 0
    ? `${cartAction}, ${itemCount} ${itemCount === 1 ? "item" : "itens"}`
    : cartAction;

  const toggleCart = () => {
    if (isCartOpen) closeCart();
    else openCart();
  };

  return (
    <header className="sticky top-0 z-50 bg-white shadow-sm border-b border-green-100">
      <div className="bg-green-700 text-white text-xs py-1 text-center font-medium">
        🌿 Produtos Natura — disponibilidade confirmada pelo WhatsApp
      </div>

      <div className="container mx-auto px-4 h-20 flex items-center justify-between">
        {/* LOGO AREA */}
        <Link href="/" className="flex items-center gap-2 group">
          <div className="relative w-10 h-10 bg-green-100 rounded-full flex items-center justify-center group-hover:scale-110 transition-transform">
            <Leaf aria-hidden="true" className="text-green-600 fill-green-600" size={20} />
          </div>
          <div className="flex flex-col">
            <span className="text-xl font-black text-slate-800 leading-none group-hover:text-green-700 transition-colors">
              Mix Novidades
            </span>
            <span className="text-xs font-bold text-green-600 uppercase tracking-widest">
              Produtos Natura
            </span>
          </div>
        </Link>

        {/* ACTIONS */}
        <div className="flex items-center gap-2 md:gap-4">
          {/* Cart Button */}
          <Button
            onClick={toggleCart}
            aria-label={cartLabel}
            aria-expanded={isCartOpen}
            className="relative bg-orange-600 hover:bg-orange-700 text-white rounded-full h-12 w-12 p-0 shadow-lg shadow-orange-200 transition-all hover:scale-105"
          >
            <ShoppingCart aria-hidden="true" size={22} />
            {itemCount > 0 && (
              <span aria-hidden="true" className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] w-5 h-5 flex items-center justify-center rounded-full font-bold border-2 border-white">
                {itemCount}
              </span>
            )}
          </Button>
        </div>
      </div>
    </header>
  );
}
