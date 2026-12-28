import Dialog from './Dialog';
import { useState, type FormEvent } from 'react';
import { firstName } from '../names';
import type { DeckCard } from '../types';

interface Props {
  card: DeckCard;
  initialPrompt?: number;
  photoIndex: number;
  onClose: () => void;
  onSend: (note: string, photoIndex?: number, promptIndex?: number) => void;
}

export default function SparkSheet({ card, initialPrompt, photoIndex, onClose, onSend }: Props) {
  const [choice, setChoice] = useState(initialPrompt !== undefined ? 'prompt:' + initialPrompt : card.photos.length ? 'photo:' + photoIndex : card.prompts.length ? 'prompt:0' : 'profile');
  const [note, setNote] = useState('');
  const given = firstName(card.displayName);
  const index = Number(choice.split(':')[1]);
  const photo = choice.startsWith('photo:') ? card.photos[index] : undefined;
  const prompt = choice.startsWith('prompt:') ? card.prompts[index] : undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = note.trim();
    onSend(text, photo ? index : undefined, prompt ? index : undefined);
  }

  return (
    <Dialog label="Send a like" onClose={onClose} >
        <div className="sheet-grip" />
        <p className="eyebrow">Spark</p>
        <h2 className="page-title" style={{ marginTop: 0 }}>
          Send {given} a like
        </h2>
        <p className="page-sub">Your note is shared only if you both like each other.</p>

        <label className="label" htmlFor="like-item">What caught your eye?</label>
        <select id="like-item" className="select" value={choice} onChange={e => setChoice(e.target.value)}>
          <option value="profile">Their profile</option>
          {card.photos.map((url,i) => <option key={url} value={'photo:' + i}>Photo {i+1}</option>)}
          {card.prompts.map((item,i) => <option key={item.question} value={'prompt:' + i}>{item.question}</option>)}
        </select>
        {prompt && <blockquote className="prompt-answer">{prompt.answer}</blockquote>}
        {photo && (
          <div className="spark-photo" style={{ backgroundImage: `url(${photo})` }} />
        )}

        <form onSubmit={submit}>
          <div className="field">
            <label className="label" htmlFor="spark">Note (optional)</label>
            <textarea
              id="spark"
              className="textarea"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={120}
              placeholder={`What would you like to say?`}
            />
          </div>
          <button className="btn" type="submit">
            Send like
          </button>
          <button className="btn btn-ghost" type="button" onClick={onClose} style={{ marginTop: 10 }}>
            Cancel
          </button>
        </form>
    </Dialog>
  );
}
