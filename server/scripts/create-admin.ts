import { loadEnvFile } from 'node:process'
import { PrismaPg } from '@prisma/adapter-pg'
import * as bcrypt from 'bcryptjs'
import { PrismaClient } from '../generated/prisma/client'

loadEnvFile()

const email = process.env.ADMIN_EMAIL ?? 'admin@safepath.local'
const password = process.env.ADMIN_PASSWORD ?? 'Admin@12345'
const fullName = process.env.ADMIN_FULL_NAME ?? 'SafePath Admin'

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set')
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL,
    }),
  })

  try {
    const hashedPassword = await bcrypt.hash(password, 10)

    const admin = await prisma.user.upsert({
      where: { email },
      update: {
        fullName,
        password: hashedPassword,
        role: 'ADMIN',
        verified: true,
      },
      create: {
        fullName,
        email,
        password: hashedPassword,
        role: 'ADMIN',
        verified: true,
      },
    })

    console.log(`Admin ready: ${admin.email}`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
