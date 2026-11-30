import { createElement } from 'react';

const dos = (n) => String(n).padStart(2, '0');
const aTexto = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;

// Versión web: <input type="date"> del navegador (en iPhone abre el selector de fecha del sistema).
// Mantiene la hora del valor original y avisa con onValueChange(evento, fecha), igual que el nativo.
export default function SelectorFecha({ value, maximumDate, themeVariant, onValueChange }) {
  const cambiar = (evento) => {
    const texto = evento.target.value;
    if (!texto) return;
    const [a, m, d] = texto.split('-').map(Number);
    const nueva = new Date(value);
    nueva.setFullYear(a, m - 1, d);
    onValueChange?.(evento, nueva);
  };

  return createElement('input', {
    type: 'date',
    value: aTexto(value),
    max: maximumDate ? aTexto(maximumDate) : undefined,
    onChange: cambiar,
    style: {
      width: '100%',
      boxSizing: 'border-box',
      padding: 14,
      fontSize: 18,
      borderRadius: 14,
      border: '1px solid #8884',
      background: 'transparent',
      color: themeVariant === 'dark' ? '#fff' : '#111',
      colorScheme: themeVariant === 'dark' ? 'dark' : 'light',
    },
  });
}
