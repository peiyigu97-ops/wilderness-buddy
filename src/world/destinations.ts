/**
 * Calm real places the game can drop the player on — the "刷地图" (spin the map)
 * pool. Each session picks one (lib/destination.ts); the descent flies to it, and
 * the island that follows is generated from it.
 *
 * Chosen to be gentle, widely recognisable and politically uncontroversial:
 * parks, valleys, coasts, villages and islands. Spread across every continent
 * and the main biomes so two consecutive sessions rarely feel alike.
 *
 * Coordinates are decimal degrees, north and east positive. `biome` is what the
 * island's look is generated from (see world/biomes.ts when it lands); it is a
 * judgement of how the place reads from the air, not a Köppen class.
 */
export type BiomeKey = 'temperate' | 'boreal' | 'tropical' | 'arid' | 'alpine' | 'coastal' | 'steppe' | 'subpolar'

export interface Destination {
  id: string
  name: string
  country: string
  lat: number
  lon: number
  biome: BiomeKey
}

export const DESTINATIONS: Destination[] = [
  // Asia
  { id: 'kyoto', name: 'Kyoto', country: 'Japan', lat: 35.01, lon: 135.77, biome: 'temperate' },
  { id: 'biei', name: 'Biei, Hokkaido', country: 'Japan', lat: 43.59, lon: 142.47, biome: 'steppe' },
  { id: 'jeju', name: 'Jeju Island', country: 'South Korea', lat: 33.45, lon: 126.57, biome: 'coastal' },
  { id: 'guilin', name: 'Guilin', country: 'China', lat: 25.27, lon: 110.29, biome: 'tropical' },
  { id: 'dali', name: 'Dali, Yunnan', country: 'China', lat: 25.61, lon: 100.27, biome: 'alpine' },
  { id: 'ubud', name: 'Ubud, Bali', country: 'Indonesia', lat: -8.51, lon: 115.26, biome: 'tropical' },
  { id: 'luangprabang', name: 'Luang Prabang', country: 'Laos', lat: 19.89, lon: 102.13, biome: 'tropical' },
  { id: 'chiangmai', name: 'Chiang Mai', country: 'Thailand', lat: 18.79, lon: 98.99, biome: 'tropical' },
  { id: 'pokhara', name: 'Pokhara', country: 'Nepal', lat: 28.21, lon: 83.99, biome: 'alpine' },
  { id: 'paro', name: 'Paro', country: 'Bhutan', lat: 27.43, lon: 89.41, biome: 'alpine' },
  { id: 'munnar', name: 'Munnar, Kerala', country: 'India', lat: 10.09, lon: 77.06, biome: 'tropical' },
  { id: 'maldives', name: 'Baa Atoll', country: 'Maldives', lat: 5.1, lon: 73.0, biome: 'coastal' },
  { id: 'mongolia', name: 'Orkhon Valley', country: 'Mongolia', lat: 47.35, lon: 102.8, biome: 'steppe' },
  { id: 'wadirum', name: 'Wadi Rum', country: 'Jordan', lat: 29.57, lon: 35.42, biome: 'arid' },

  // Europe
  { id: 'santorini', name: 'Santorini', country: 'Greece', lat: 36.39, lon: 25.46, biome: 'coastal' },
  { id: 'tuscany', name: "Val d'Orcia", country: 'Italy', lat: 43.07, lon: 11.61, biome: 'steppe' },
  { id: 'dolomites', name: "Cortina d'Ampezzo", country: 'Italy', lat: 46.54, lon: 12.14, biome: 'alpine' },
  { id: 'hallstatt', name: 'Hallstatt', country: 'Austria', lat: 47.56, lon: 13.65, biome: 'alpine' },
  { id: 'blackforest', name: 'Black Forest', country: 'Germany', lat: 48.0, lon: 8.2, biome: 'temperate' },
  { id: 'glencoe', name: 'Glencoe', country: 'Scotland', lat: 56.68, lon: -5.1, biome: 'boreal' },
  { id: 'algarve', name: 'Algarve', country: 'Portugal', lat: 37.02, lon: -7.93, biome: 'coastal' },
  { id: 'madeira', name: 'Madeira', country: 'Portugal', lat: 32.76, lon: -16.96, biome: 'coastal' },
  { id: 'lofoten', name: 'Reine, Lofoten', country: 'Norway', lat: 67.93, lon: 13.09, biome: 'subpolar' },
  { id: 'tromso', name: 'Tromsø', country: 'Norway', lat: 69.65, lon: 18.96, biome: 'subpolar' },
  { id: 'savonlinna', name: 'Savonlinna', country: 'Finland', lat: 61.87, lon: 28.88, biome: 'boreal' },
  { id: 'thingvellir', name: 'Thingvellir', country: 'Iceland', lat: 64.26, lon: -21.13, biome: 'subpolar' },
  { id: 'faroe', name: 'Gásadalur, Faroe Islands', country: 'Denmark', lat: 62.11, lon: -7.43, biome: 'coastal' },

  // Africa
  { id: 'merzouga', name: 'Merzouga', country: 'Morocco', lat: 31.1, lon: -4.01, biome: 'arid' },
  { id: 'sossusvlei', name: 'Sossusvlei', country: 'Namibia', lat: -24.73, lon: 15.29, biome: 'arid' },
  { id: 'capepoint', name: 'Cape of Good Hope', country: 'South Africa', lat: -34.36, lon: 18.47, biome: 'coastal' },
  { id: 'drakensberg', name: 'Drakensberg', country: 'South Africa', lat: -29.0, lon: 29.25, biome: 'alpine' },
  { id: 'serengeti', name: 'Serengeti', country: 'Tanzania', lat: -2.33, lon: 34.83, biome: 'steppe' },
  { id: 'zanzibar', name: 'Zanzibar', country: 'Tanzania', lat: -6.16, lon: 39.2, biome: 'tropical' },

  // North America
  { id: 'banff', name: 'Banff', country: 'Canada', lat: 51.18, lon: -115.57, biome: 'alpine' },
  { id: 'tofino', name: 'Tofino', country: 'Canada', lat: 49.15, lon: -125.9, biome: 'coastal' },
  { id: 'yellowknife', name: 'Yellowknife region', country: 'Canada', lat: 62.45, lon: -114.37, biome: 'boreal' },
  { id: 'stowe', name: 'Stowe, Vermont', country: 'USA', lat: 44.47, lon: -72.69, biome: 'temperate' },
  { id: 'bigsur', name: 'Big Sur', country: 'USA', lat: 36.27, lon: -121.81, biome: 'coastal' },
  { id: 'sedona', name: 'Sedona', country: 'USA', lat: 34.87, lon: -111.76, biome: 'arid' },
  { id: 'kauai', name: 'Kauai, Hawaii', country: 'USA', lat: 22.08, lon: -159.5, biome: 'tropical' },
  { id: 'oaxaca', name: 'Oaxaca', country: 'Mexico', lat: 17.06, lon: -96.72, biome: 'steppe' },
  { id: 'monteverde', name: 'Monteverde', country: 'Costa Rica', lat: 10.3, lon: -84.82, biome: 'tropical' },

  // South America
  { id: 'quito', name: 'Quito highlands', country: 'Ecuador', lat: -0.18, lon: -78.47, biome: 'alpine' },
  { id: 'cusco', name: 'Cusco', country: 'Peru', lat: -13.52, lon: -71.97, biome: 'alpine' },
  { id: 'atacama', name: 'San Pedro de Atacama', country: 'Chile', lat: -22.91, lon: -68.2, biome: 'arid' },
  { id: 'paine', name: 'Torres del Paine', country: 'Chile', lat: -50.94, lon: -73.4, biome: 'steppe' },
  { id: 'bariloche', name: 'Bariloche', country: 'Argentina', lat: -41.13, lon: -71.31, biome: 'alpine' },
  { id: 'paraty', name: 'Paraty', country: 'Brazil', lat: -23.22, lon: -44.72, biome: 'tropical' },

  // Oceania
  { id: 'hobart', name: 'Hobart, Tasmania', country: 'Australia', lat: -42.88, lon: 147.33, biome: 'temperate' },
  { id: 'fiordland', name: 'Milford Sound', country: 'New Zealand', lat: -44.67, lon: 167.93, biome: 'alpine' },
  { id: 'wanaka', name: 'Wanaka', country: 'New Zealand', lat: -44.7, lon: 169.14, biome: 'steppe' },
  { id: 'taveuni', name: 'Taveuni', country: 'Fiji', lat: -16.85, lon: -179.98, biome: 'tropical' },
  { id: 'kingscanyon', name: 'Watarrka', country: 'Australia', lat: -24.25, lon: 131.55, biome: 'arid' }
]

export const destinationById = (id: string) => DESTINATIONS.find((d) => d.id === id)
