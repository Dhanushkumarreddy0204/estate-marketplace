import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { now, password } from './core.mjs'

const accounts = [
  ['Ananya Rao', 'buyer@estate.example'],
  ['Priya Menon', 'priya@estate.example'],
  ['Arjun Reddy', 'arjun@estate.example'],
]

const properties = [
  {
    seller: 1, photo: 1, title: 'Parkside Apartment', type: 'Apartment', locality: 'Kondapur',
    price: 9_500_000, beds: 2, baths: 2, area: 1280,
    description: 'A corner apartment with a covered balcony, a separate utility area and one basement parking space. The community has a landscaped courtyard and a walking track.',
    amenities: ['Covered parking', 'Lift', 'Walking track', 'Power backup'],
  },
  {
    seller: 2, photo: 2, title: 'Courtyard Villa', type: 'Villa', locality: 'Kokapet',
    price: 37_500_000, beds: 4, baths: 4, area: 3150,
    description: 'A two-storey villa with a private courtyard, a ground-floor guest suite and a family lounge upstairs. The covered driveway accommodates two cars.',
    amenities: ['Private garden', 'Covered parking', 'Clubhouse', '24-hour security'],
  },
  {
    seller: 1, photo: 3, title: 'Oakwood Apartment', type: 'Apartment', locality: 'Gachibowli',
    price: 17_500_000, beds: 3, baths: 3, area: 1840,
    description: 'A three-bedroom apartment with a dedicated study nook and a deep balcony off the living room. The complex has a gym, pool and visitor parking.',
    amenities: ['Gym', 'Swimming pool', 'Visitor parking', 'Lift'],
  },
  {
    seller: 2, photo: 4, title: 'Fernstone Townhouse', type: 'Townhouse', locality: 'Nallagandla',
    price: 24_000_000, beds: 3, baths: 3, area: 2260,
    description: 'A three-bedroom townhouse with a separate dining room, a rear patio and a top-floor terrace. The community has a play area and walking paths.',
    amenities: ['Terrace', 'Play area', 'Covered parking', '24-hour security'],
  },
]

export async function seedDemo({ get, run, atomic, notify, uploads }) {
  const seeded = () => get('SELECT id FROM demo_seed WHERE id=1')
  if (seeded()) return

  const passwords = await Promise.all(accounts.map(() => password('EstateDemo2026!')))
  atomic(() => {
    if (seeded()) return
    const ids = accounts.map(([name, email], index) =>
      Number(run('INSERT INTO users(name,email,password) VALUES (?,?,?)', name, email, passwords[index]).lastInsertRowid),
    )
    const listings = properties.map((property) => {
      const { seller, photo, title, description, type, locality, price, beds, baths, area, amenities } = property
      const sellerId = ids[seller]
      const id = Number(run(
        `INSERT INTO listings(seller_id,title,description,type,city,region,locality,price,currency,beds,baths,area,amenities,review)
         VALUES (?,?,?,?,'Hyderabad','Telangana',?,?,'INR',?,?,?,?,'verified')`,
        sellerId, title, description, type, locality, price, beds, baths, area, JSON.stringify(amenities),
      ).lastInsertRowid)
      const fileId = `dea00000-0000-4000-8000-${String(photo).padStart(12, '0')}`
      copyFileSync(new URL(`../src/assets/project_img_${photo}.jpg`, import.meta.url), join(uploads, fileId))
      run(
        "INSERT INTO files(id,owner_id,listing_id,kind,mime,filename) VALUES (?,?,?,'image','image/jpeg',?)",
        fileId, sellerId, id, `demo-property-${photo}.jpg`,
      )
      return id
    })

    const [buyer, priya, arjun] = ids
    const visits = [
      {
        seller: priya, listing: listings[0], days: 3, status: 'confirmed',
        enquiry: 'Is the covered parking space included in the asking price?',
        reply: 'Yes, one basement spot is included. I can show it to you at the viewing.',
        note: 'Meet at the main security gate.',
      },
      {
        seller: arjun, listing: listings[1], days: 7, status: 'pending',
        enquiry: 'Could I view the ground-floor guest suite and courtyard?',
        reply: 'Yes. Please suggest a time and I will confirm it in the inbox.',
        note: 'Please include time to see the guest suite.',
      },
    ]
    for (const { seller, listing, days, status, enquiry, reply, note } of visits) {
      run('INSERT INTO favourites(user_id,listing_id) VALUES (?,?)', buyer, listing)
      const thread = Number(run(
        'INSERT INTO threads(listing_id,buyer_id,seller_id) VALUES (?,?,?)', listing, buyer, seller,
      ).lastInsertRowid)
      run('INSERT INTO messages(thread_id,author_id,body) VALUES (?,?,?),(?,?,?)',
        thread, buyer, enquiry, thread, seller, reply)
      run('INSERT INTO visits(thread_id,proposed_by,scheduled_at,note,status) VALUES (?,?,?,?,?)',
        thread, buyer, now() + days * 86400, note, status)
      notify(buyer, 'The seller replied to your demo enquiry', `/inbox/${thread}`)
      notify(seller, 'New demo property enquiry', `/inbox/${thread}`)
    }
    run('INSERT INTO demo_seed(id) VALUES (1)')
  })
}
