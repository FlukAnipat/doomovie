import { z } from "zod";

export const imdbId = z.string().regex(/^tt\d{7,10}$/);
export const movieQuery = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
const text = z
  .string()
  .max(12000)
  .transform((value) => (value === "N/A" ? null : value));
export function safePoster(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "m.media-amazon.com" &&
      !url.username &&
      !url.password &&
      !url.port
      ? url.href
      : null;
  } catch {
    return null;
  }
}
const poster = z.string().max(2048).transform(safePoster);
const base = z.object({
  Title: z.string().min(1).max(500),
  Year: text,
  imdbID: imdbId,
  Type: z.enum(["movie", "series", "episode"]),
  Poster: poster,
});
export const upstreamSearch = z.object({
  Response: z.literal("True"),
  Search: z.array(base).max(10),
  totalResults: z
    .string()
    .regex(/^\d{1,7}$/)
    .transform(Number),
});
export const upstreamMovie = base.extend({
  Response: z.literal("True"),
  Rated: text,
  Runtime: text,
  Genre: text,
  Director: text,
  Actors: text,
  Plot: text,
  Language: text,
  Country: text,
  imdbRating: text,
  Ratings: z
    .array(
      z.object({ Source: z.string().max(100), Value: z.string().max(100) }),
    )
    .max(20)
    .default([]),
});
const card = z.object({
  id: imdbId,
  title: z.string().min(1).max(500),
  year: z.string().nullable(),
  type: z.enum(["movie", "series", "episode"]),
  poster: z
    .string()
    .refine((value) => safePoster(value) === value)
    .nullable(),
});
export const movieSearchResult = z.object({
  items: z.array(card).max(10),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1).max(100),
});
export const movieDetail = card.extend({
  rated: z.string().nullable(),
  runtime: z.string().nullable(),
  genre: z.string().nullable(),
  director: z.string().nullable(),
  actors: z.string().nullable(),
  plot: z.string().nullable(),
  language: z.string().nullable(),
  country: z.string().nullable(),
  rating: z.string().nullable(),
  ratings: z.array(z.object({ source: z.string(), value: z.string() })),
});
export type MovieCard = z.infer<typeof card>;
export type MovieDetail = z.infer<typeof movieDetail>;
export function movieTrailerQuery(movie: Pick<MovieCard, "title" | "year">) {
  return movieQuery.parse(
    `${movie.title.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 65)} ${(movie.year || "").slice(0, 12)} official trailer`,
  );
}
export function movieCard(value: z.infer<typeof base>): MovieCard {
  return {
    id: value.imdbID,
    title: value.Title,
    year: value.Year,
    type: value.Type,
    poster: value.Poster,
  };
}
