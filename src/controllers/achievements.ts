import { Request, Response } from "express";
import asyncHandler = require("express-async-handler");
import sql from "../config/db";

const ACHIEVEMENT_TYPES = ["counter", "threshold", "event", "streak", "record"];
const ACHIEVEMENT_RARITIES = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
];

// get all achievements by a user id
const getAchievementsByUserId = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    if (!id) {
      res.status(400);
      throw new Error("User ID is required");
    }

    const achievements = await sql`
      SELECT
        a.id,
        a.code,
        a.name,
        a.description,
        a.category,
        a.points,
        a.target_value,
        a.type,
        a.icon,
        a.rarity,
        a.is_hidden,
        a.repeatable,
        a.sort_order,
        COALESCE(ua.current_value, 0) AS current_value,
        ua.unlocked_at,
        CASE
          WHEN ua.unlocked_at IS NOT NULL THEN TRUE
          ELSE FALSE
        END AS is_unlocked
      FROM achievements a
      LEFT JOIN user_achievements ua
        ON ua.achievement_id = a.id
        AND ua.user_id = ${id}
      WHERE a.is_active = TRUE
      ORDER BY a.sort_order ASC, a.points ASC
    `;

    const totalAchievements = achievements.length;

    const unlockedAchievements = achievements.filter(
      (achievement) => achievement.is_unlocked
    ).length;

    const totalPoints = achievements
      .filter((achievement) => achievement.is_unlocked)
      .reduce((total, achievement) => total + Number(achievement.points), 0);

    res.status(200).json({
      achievements,
      stats: {
        total_achievements: totalAchievements,
        unlocked_achievements: unlockedAchievements,
        locked_achievements: totalAchievements - unlockedAchievements,
        total_points: totalPoints,
        completion_percentage: totalAchievements
          ? Number(
              ((unlockedAchievements / totalAchievements) * 100).toFixed(1)
            )
          : 0,
      },
    });
  }
);


const getAchievements = asyncHandler(async (req: Request, res: Response) => {
  const { category, type, active } = req.query;

  const categoryFilter = typeof category === "string" ? category : null;
  const typeFilter = typeof type === "string" ? type : null;
  const activeFilter =
    active === "true" ? true : active === "false" ? false : null;

  const achievements = await sql`
    SELECT *
    FROM achievements
    WHERE
      (${categoryFilter}::TEXT IS NULL OR category = ${categoryFilter})
      AND (${typeFilter}::TEXT IS NULL OR type = ${typeFilter})
      AND (${activeFilter}::BOOLEAN IS NULL OR is_active = ${activeFilter})
    ORDER BY created_at DESC, id ASC
  `;

  res.status(200).json(achievements);
});

const getAchievement = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  if (!id || !/^\d+$/.test(id)) {
    res.status(400).json({ message: "A valid achievement ID is required." });
    return;
  }

  const achievements = await sql`
    SELECT *
    FROM achievements
    WHERE id = ${Number(id)}
    LIMIT 1
  `;

  if (achievements.length === 0) {
    res.status(404).json({ message: "Achievement not found." });
    return;
  }

  res.status(200).json(achievements[0]);
});

const createAchievement = asyncHandler(async (req: Request, res: Response) => {
  const {
    code,
    name,
    description,
    category,
    points = 0,
    target_value = 0,
    type,
    icon = null,
    rarity = "common",
    is_active = true,
    is_hidden = false,
    repeatable = false,
  } = req.body;

  if (
    typeof code !== "string" ||
    !code.trim() ||
    typeof name !== "string" ||
    !name.trim() ||
    typeof description !== "string" ||
    !description.trim() ||
    typeof category !== "string" ||
    !category.trim() ||
    typeof type !== "string" ||
    !ACHIEVEMENT_TYPES.includes(type)
  ) {
    res.status(400).json({
      message:
        "code, name, description, category, and a valid type are required.",
    });
    return;
  }

  if (!ACHIEVEMENT_RARITIES.includes(rarity)) {
    res.status(400).json({ message: "Invalid achievement rarity." });
    return;
  }

  const numericPoints = Number(points);
  const numericTarget = Number(target_value);

  if (
    !Number.isInteger(numericPoints) ||
    numericPoints < 0 ||
    !Number.isInteger(numericTarget) ||
    numericTarget < 0
  ) {
    res.status(400).json({
      message: "points and target_value must be non-negative integers.",
    });
    return;
  }

  if (
    typeof is_active !== "boolean" ||
    typeof is_hidden !== "boolean" ||
    typeof repeatable !== "boolean"
  ) {
    res.status(400).json({
      message: "is_active, is_hidden, and repeatable must be boolean values.",
    });
    return;
  }

  try {
    const achievements = await sql`
      INSERT INTO achievements (
        code,
        name,
        description,
        category,
        points,
        target_value,
        type,
        icon,
        rarity,
        is_active,
        is_hidden,
        repeatable
      )
      VALUES (
        ${code.trim()},
        ${name.trim()},
        ${description.trim()},
        ${category.trim()},
        ${numericPoints},
        ${numericTarget},
        ${type},
        ${icon === null || typeof icon === "string" ? icon : null},
        ${rarity},
        ${is_active},
        ${is_hidden},
        ${repeatable}
      )
      RETURNING *
    `;

    res.status(201).json({
      message: "Achievement created successfully.",
      achievement: achievements[0],
    });
  } catch (error: any) {
    if (error?.code === "23505") {
      res
        .status(409)
        .json({ message: "An achievement with this code already exists." });
      return;
    }
    throw error;
  }
});

const updateAchievement = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  if (!id || !/^\d+$/.test(id)) {
    res.status(400).json({ message: "A valid achievement ID is required." });
    return;
  }

  const existingRows = await sql`
    SELECT *
    FROM achievements
    WHERE id = ${Number(id)}
    LIMIT 1
  `;

  if (existingRows.length === 0) {
    res.status(404).json({ message: "Achievement not found." });
    return;
  }

  const existing = existingRows[0] as Record<string, any>;
  const body = req.body as Record<string, any>;

  const stringFields = [
    "code",
    "name",
    "description",
    "category",
    "type",
    "icon",
    "rarity",
  ];
  const integerFields = ["points", "target_value"];
  const booleanFields = ["is_active", "is_hidden", "repeatable"];

  for (const field of stringFields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      if (field === "icon" && body[field] === null) continue;
      if (typeof body[field] !== "string") {
        res.status(400).json({ message: `${field} must be a string.` });
        return;
      }
      if (
        ["code", "name", "description", "category", "type", "rarity"].includes(
          field,
        ) &&
        !body[field].trim()
      ) {
        res.status(400).json({ message: `${field} cannot be empty.` });
        return;
      }
    }
  }

  for (const field of integerFields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      const value = Number(body[field]);
      if (!Number.isInteger(value) || value < 0) {
        res
          .status(400)
          .json({ message: `${field} must be a non-negative integer.` });
        return;
      }
      body[field] = value;
    }
  }

  for (const field of booleanFields) {
    if (
      Object.prototype.hasOwnProperty.call(body, field) &&
      typeof body[field] !== "boolean"
    ) {
      res.status(400).json({ message: `${field} must be a boolean value.` });
      return;
    }
  }

  const updatedType = Object.prototype.hasOwnProperty.call(body, "type")
    ? body.type
    : existing.type;
  const updatedRarity = Object.prototype.hasOwnProperty.call(body, "rarity")
    ? body.rarity
    : existing.rarity;

  if (!ACHIEVEMENT_TYPES.includes(updatedType)) {
    res.status(400).json({ message: "Invalid achievement type." });
    return;
  }
  if (!ACHIEVEMENT_RARITIES.includes(updatedRarity)) {
    res.status(400).json({ message: "Invalid achievement rarity." });
    return;
  }

  const code = Object.prototype.hasOwnProperty.call(body, "code")
    ? body.code.trim()
    : existing.code;
  const name = Object.prototype.hasOwnProperty.call(body, "name")
    ? body.name.trim()
    : existing.name;
  const description = Object.prototype.hasOwnProperty.call(body, "description")
    ? body.description.trim()
    : existing.description;
  const category = Object.prototype.hasOwnProperty.call(body, "category")
    ? body.category.trim()
    : existing.category;
  const points = Object.prototype.hasOwnProperty.call(body, "points")
    ? body.points
    : existing.points;
  const target_value = Object.prototype.hasOwnProperty.call(
    body,
    "target_value",
  )
    ? body.target_value
    : existing.target_value;
  const type = updatedType;
  const icon = Object.prototype.hasOwnProperty.call(body, "icon")
    ? body.icon
    : existing.icon;
  const rarity = updatedRarity;
  const is_active = Object.prototype.hasOwnProperty.call(body, "is_active")
    ? body.is_active
    : existing.is_active;
  const is_hidden = Object.prototype.hasOwnProperty.call(body, "is_hidden")
    ? body.is_hidden
    : existing.is_hidden;
  const repeatable = Object.prototype.hasOwnProperty.call(body, "repeatable")
    ? body.repeatable
    : existing.repeatable;

  try {
    const achievements = await sql`
      UPDATE achievements
      SET
        code = ${code},
        name = ${name},
        description = ${description},
        category = ${category},
        points = ${points},
        target_value = ${target_value},
        type = ${type},
        icon = ${icon},
        rarity = ${rarity},
        is_active = ${is_active},
        is_hidden = ${is_hidden},
        repeatable = ${repeatable},
        updated_at = NOW()
      WHERE id = ${Number(id)}
      RETURNING *
    `;

    res.status(200).json({
      message: "Achievement updated successfully.",
      achievement: achievements[0],
    });
  } catch (error: any) {
    if (error?.code === "23505") {
      res
        .status(409)
        .json({ message: "An achievement with this code already exists." });
      return;
    }
    throw error;
  }
});

export {
  getAchievements,
  getAchievement,
  createAchievement,
  updateAchievement,
  getAchievementsByUserId,
};
