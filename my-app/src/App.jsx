import { useState } from 'react'

const songs = [
  { id: 1, title: 'Bags', artist: 'Clairo' },
  { id: 2, title: 'Ribs', artist: 'Lorde' },
  { id: 3, title: 'About You', artist: 'The 1975' },
]

function Song({ title, artist }) {
  const [favorite, setFavorite] = useState(false)

  return (
    <li>
      {title}
      {favorite && ' ★'} by {artist}{' '}
      <button type="button" onClick={() => setFavorite((f) => !f)}>
        {favorite ? 'Unfavorite' : 'Favorite'}
      </button>
    </li>
  )
}

function App() {
  return (
    <div>
      <h1>My Playlist</h1>
      <ul>
        {songs.map((song) => (
          <Song key={song.id} title={song.title} artist={song.artist} />
        ))}
      </ul>
    </div>
  )
}

export default App