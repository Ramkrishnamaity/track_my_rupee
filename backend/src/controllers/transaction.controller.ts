import type { RequestHandler } from "express"

import { LLM_MESSAGES, LLM_MODELS, LLM_PROMPTS } from "@/config/llm"
import { TransactionModel } from "@/models/transaction.model"
import { generateJson } from "@/services/llm.service"
import { ApiError } from "@/utils/api-error"
import { ApiResponse } from "@/utils/api-response"
import {
  isValidDate,
  isValidTime,
  quickAddReply,
  type CreateTransactionBody,
  type ListTransactionsQuery,
  type ParseTransactionBody,
} from "@/validators/transaction.validator"

// Business logic only; the route's middlewares already checked login, input and the database.

/** GET /transactions?year=&month=&type=&categoryId=&page=&limit= */
export const listTransactions: RequestHandler = async (req, res) => {
  const { year, month, type, categoryId, page, limit } = req.validatedQuery as ListTransactionsQuery
  const { rows, total } = await TransactionModel.list(
    req.user!.id,
    { year, month, type, categoryId },
    page,
    limit
  )

  ApiResponse.success(res, "Transactions fetched", {
    items: rows,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  })
}

/** POST /transactions: also updates balances and budgets.spent */
export const createTransaction: RequestHandler = async (req, res) => {
  const transaction = await TransactionModel.create(req.user!.id, req.body as CreateTransactionBody)
  ApiResponse.success(res, "Transaction added", transaction, 201)
}

/** POST /transactions/parse: Quick add. Gemini reads the text into a draft; nothing is saved. */
export const parseTransaction: RequestHandler = async (req, res) => {
  const { text, date: today, time: now } = req.body as ParseTransactionBody
  const categories = res.locals.categories!
  const messages = LLM_MESSAGES.quickAdd

  const reply = await generateJson({
    model: LLM_MODELS.quickAdd,
    system: LLM_PROMPTS.quickAdd,
    input: {
      text,
      today,
      now: now.slice(0, 5),
      categories: categories.map(({ id, name, type }) => ({ id, name, type })),
    },
    schema: quickAddReply,
    errorMessage: messages.unavailable,
  })

  const amount = Math.round((reply.amount ?? 0) * 100) / 100
  if (!reply.valid || !(amount > 0) || amount > 9_999_999_999.99) throw new ApiError(422, messages.invalid)

  const category = categories.find((c) => c.id === reply.categoryId && c.type === reply.type)
  if (!category) throw new ApiError(422, messages.noCategory)

  // No date/time in the text, an unreadable one, or one in the future → the user's "now".
  let date = isValidDate(reply.date) ? reply.date : today
  let time = isValidTime(reply.time) ? reply.time.slice(0, 5) : now.slice(0, 5)
  if (`${date} ${time}` > `${today} ${now.slice(0, 5)}`) {
    date = today
    time = now.slice(0, 5)
  }

  ApiResponse.success(res, "Transaction read successfully", {
    type: category.type,
    categoryId: category.id,
    categoryName: category.name,
    paymentMethod: [1, 2, 3, 4].includes(reply.paymentMethod) ? reply.paymentMethod : 1,
    title: reply.title.trim().slice(0, 50) || category.name,
    amount,
    date,
    time,
  })
}

/** DELETE /transactions/:id: also reverses balances and budgets.spent */
export const deleteTransaction: RequestHandler = async (req, res) => {
  await TransactionModel.delete(req.user!.id, res.locals.transaction!)
  ApiResponse.success(res, "Transaction deleted")
}
