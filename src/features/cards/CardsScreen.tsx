import { Route, Routes } from 'react-router';
import { Deck } from './Deck';
import { Overview } from './Overview';
import { Review } from './Review';

/** `/cards` (due now, decks, add a card), `/cards/review` (the review) and `/cards/deck/:name` (one deck). */
export function CardsScreen() {
  return (
    <Routes>
      <Route index element={<Overview />} />
      <Route path="review" element={<Review />} />
      <Route path="deck/:name" element={<Deck />} />
    </Routes>
  );
}
