"use client";

import { useEffect, useId, useState } from "react";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { STORE_HOURS, STORE_HOURS_DISPLAY } from "@/lib/storeHours";

export function StoreStatusBadge() {
  const tooltipId = useId();
  const [status, setStatus] = useState<{
    isOpen: boolean;
    text: string;
    colorClass: string;
  } | null>(null);

  useEffect(() => {
    const checkStatus = () => {
      // Hora de Boa Vista, não a do celular: quem está em outro fuso via
      // "Fechado" com a loja aberta.
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Boa_Vista",
          weekday: "short",
          hour: "numeric",
          minute: "numeric",
          hourCycle: "h23",
        })
          .formatToParts(new Date())
          .map((p) => [p.type, p.value]),
      );
      const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday); // 0 = Domingo
      const hour = Number(parts.hour);
      const minutes = Number(parts.minute);
      const currentTime = hour + minutes / 60;

      // Fonte única do horário: src/lib/storeHours.ts.
      const schedule = STORE_HOURS;

      const today = schedule[day];
      let isOpen = false;
      let text = "";
      let colorClass = "bg-slate-100 text-slate-700 border-slate-300"; // Padrão (Fechado)

      // 1. Verifica se está ABERTO agora
      if (currentTime >= today.open && currentTime < today.close) {
        isOpen = true;

        // Formata hora de fechamento (ex: 13:00)
        const closeHour = Math.floor(today.close);
        const closeMin = (today.close % 1) * 60;
        const closeStr = `${closeHour.toString().padStart(2, "0")}:${closeMin
          .toString()
          .padStart(2, "0")}`;

        // Lógica "Fecha em Breve" (Faltando menos de 1 hora)
        if (today.close - currentTime <= 1) {
          text = `Fecha em breve às ${closeStr}`;
          colorClass = "bg-amber-50 text-amber-800 border-amber-200";
        } else {
          text = `Aberto até às ${closeStr}`;
          colorClass = "bg-green-50 text-green-800 border-green-200";
        }
      } else {
        // 2. Se estiver FECHADO, calcula a próxima abertura
        let nextDayIndex = day;
        let foundNext = false;
        let label = "Amanhã";
        let daysChecked = 0;

        // Loop para achar o próximo dia de trabalho
        while (!foundNext && daysChecked < 7) {
          // Avança pro próximo dia (se for fechado hoje a noite, começa testando amanhã)
          // Se for antes de abrir hoje (madrugada), temos que testar hoje mesmo, mas o currentTime < open já cobriu isso?
          // Não, se for 06:00 (antes de abrir), o loop abaixo vai pegar "Hoje" corretamente se ajustarmos a lógica,
          // mas simplificando: se já passou do horário hoje, nextDay começa amanhã.

          if (daysChecked === 0 && currentTime < today.open) {
            // É hoje de manhã cedo
            nextDayIndex = day;
            label = "Hoje";
          } else {
            nextDayIndex = (nextDayIndex + 1) % 7;
            // Ajusta label
            if (daysChecked === 0) label = "Amanhã";
            else if (nextDayIndex === 1)
              label = "Segunda"; // Se pulou domingo, mostra dia da semana
            else {
              const weekDays = [
                "Domingo",
                "Segunda",
                "Terça",
                "Quarta",
                "Quinta",
                "Sexta",
                "Sábado",
              ];
              label = weekDays[nextDayIndex];
            }
          }

          if (schedule[nextDayIndex]) {
            const nextOpen = schedule[nextDayIndex].open;
            const openHour = Math.floor(nextOpen);
            const openMin = (nextOpen % 1) * 60;
            const openStr = `${openHour.toString().padStart(2, "0")}:${openMin
              .toString()
              .padStart(2, "0")}`;

            text = `Abre ${label} às ${openStr}`;
            foundNext = true;
          }
          daysChecked++;
        }
      }

      setStatus({ isOpen, text, colorClass });
    };

    checkStatus();
    const interval = setInterval(checkStatus, 60000); // Atualiza a cada minuto
    return () => clearInterval(interval);
  }, []);

  if (!status)
    return (
      <div className="h-8 w-32 bg-slate-200 rounded-full animate-pulse" />
    );

  return (
    <div className="inline-flex relative group">
      <div
        tabIndex={0}
        aria-describedby={tooltipId}
        className={cn(
          "flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-help",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current",
          status.colorClass
        )}
      >
        <Clock size={14} aria-hidden="true" />
        <span>{status.text}</span>
      </div>

      <div
        id={tooltipId}
        role="tooltip"
        className="absolute top-full left-0 mt-2 w-48 bg-slate-900 p-3 rounded-xl shadow-xl border border-slate-800 opacity-0 group-hover:opacity-100 invisible group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-all z-50 text-slate-300 font-normal pointer-events-none"
      >
        <p className="text-[10px] uppercase font-bold text-slate-400 mb-2">
          Horário de Funcionamento
        </p>
        <div className="space-y-1">
          {STORE_HOURS_DISPLAY.map((row) => (
            <div key={row.label} className="flex justify-between text-xs">
              <span>{row.label}</span>
              <span className="font-bold text-white">
                {row.open} - {row.close}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
