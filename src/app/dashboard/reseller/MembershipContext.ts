'use client'

import { createContext } from 'react'
import type { Progress } from './Activation'

export const MembershipContext = createContext<Progress | null>(null)
