import { useState } from 'react';
import { ArrowUp, Sparkles } from 'lucide-react';
import { HapticService } from '../../services/HapticService';
import { sendToAssistant } from '../../utils/aiAssistantInbox';

/**
 * Barra de la pantalla principal: se escribe (o se dicta con el teclado) como a una persona,
 * «hoy he hecho press con 40, 45 y 50», «recuérdame pagar el alquiler el día 1», y lo recibe
 * el asistente, que propone, pregunta si algo no está claro y aplica con un toque.
 */
export function HomeAskBar() {
  const [text, setText] = useState('');
  const send = () => {
    const value = text.trim();
    HapticService.selection();
    if (!value) { window.dispatchEvent(new CustomEvent('open-ai-assistant')); return; }
    sendToAssistant({ text: value });
    setText('');
  };
  return (
    <form
      className="home-ask-bar quick-add-shell"
      data-testid="home-ask-bar"
      onSubmit={(e) => { e.preventDefault(); send(); }}
    >
      <button
        type="button"
        className="home-ask-spark"
        aria-label="Abrir el asistente"
        onClick={() => { HapticService.selection(); window.dispatchEvent(new CustomEvent('open-ai-assistant')); }}
      >
        <Sparkles size={17} strokeWidth={2.3} />
      </button>
      <input
        className="home-ask-input"
        data-testid="home-ask-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Cuéntale algo a la IA…"
        aria-label="Cuéntale algo al asistente"
        enterKeyHint="send"
        autoComplete="off"
      />
      <button type="submit" className={`home-ask-send${text.trim() ? ' is-ready' : ''}`} aria-label="Enviar al asistente">
        <ArrowUp size={17} strokeWidth={2.6} />
      </button>
    </form>
  );
}
