import React from 'react';
import { updateNotesLines } from '../lib/updates';

/**
 * Notas de versão do manifesto de atualização, exibidas como bloco próprio
 * (uma linha por parágrafo) em vez de misturadas ao texto de status.
 */
export function UpdateNotes({
  version,
  notes,
  testId,
}: {
  version?: string;
  notes?: string;
  testId: string;
}) {
  const lines = updateNotesLines(notes);
  if (!lines.length) return null;
  return (
    <div className="app-update-notes" data-testid={testId}>
      <strong>Novidades da versão {version ?? ''}</strong>
      {lines.map((line, index) => (
        <p key={`${index}-${line.slice(0, 24)}`}>{line}</p>
      ))}
    </div>
  );
}
