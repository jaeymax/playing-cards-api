

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, 
  image_url TEXT DEFAULT NULL,
  rating INTEGER DEFAULT 1000, 
  online_status BOOLEAN DEFAULT false,
  push_token VARCHAR(255) DEFAULT NULL,
  notification_enabled BOOLEAN DEFAULT false,
  peak_rating INTEGER DEFAULT 1000,
  max_winning_streak INTEGER DEFAULT 0,
  current_winning_streak INTEGER DEFAULT 0,
  podium_finishes INTEGER DEFAULT 0,
  is_rated BOOLEAN DEFAULT false,
  country_code CHAR(2) DEFAULT NULL,
  tournaments_played INTEGER DEFAULT 0,
  tournaments_won INTEGER DEFAULT 0,
  gold_medals INTEGER DEFAULT 0,
  silver_medals INTEGER DEFAULT 0,
  bronze_medals INTEGER DEFAULT 0,
  is_guest BOOLEAN DEFAULT false,
  is_bot BOOLEAN DEFAULT false,
  location VARCHAR(100) DEFAULT NULL,
  phone VARCHAR(20) DEFAULT NULL,
  games_played INTEGER DEFAULT 0,
  games_won INTEGER DEFAULT 0,
  last_active TIMESTAMP DEFAULT NOW(),
  last_tournament_at TIMESTAMP DEFAULT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE countries (
  code VARCHAR(2) PRIMARY KEY, -- ISO 3166-1 alpha-2 country code
  name VARCHAR(100) NOT NULL
);




-- CREATE TABLE games (
--   id SERIAL PRIMARY KEY,
--   code VARCHAR(10) UNIQUE NOT NULL, -- Unique game identifier for invites
--   player1 INTEGER REFERENCES users(id) ON DELETE SET NULL,
--   player2 INTEGER REFERENCES users(id) ON DELETE SET NULL,
--   player3 INTEGER REFERENCES users(id) ON DELETE SET NULL, -- Nullable for 2-player games
--   player4 INTEGER REFERENCES users(id) ON DELETE SET NULL, -- Nullable for 2-player games
--   current_turn INTEGER REFERENCES users(id), -- Tracks which player's turn it is
--   status VARCHAR(20) CHECK (status IN ('waiting', 'in_progress', 'completed')) DEFAULT 'waiting',
--   winner INTEGER REFERENCES users(id) ON DELETE SET NULL, -- Nullable until the game ends
--   moves JSONB DEFAULT '[]', -- Stores move history
--   created_at TIMESTAMP DEFAULT NOW(),
--   updated_at TIMESTAMP DEFAULT NOW()
-- );

CREATE TABLE games (
    id SERIAL PRIMARY KEY,
    code VARCHAR(10) UNIQUE NOT NULL, -- Unique game identifier for invites
    created_by INTEGER NOT NULL REFERENCES users(id),
    is_rated BOOLEAN DEFAULT false,
    status VARCHAR(20) NOT NULL CHECK (status IN ('waiting', 'in_progress', 'completed', 'expired', 'abandoned', 'cancelled')) DEFAULT 'waiting',
    current_player_position INTEGER NOT NULL DEFAULT 0,
    -- create a challange_id column to link to the challenges table but make it nullable since not all games will be challenges
    
    player_count SMALLINT NOT NULL CHECK (player_count BETWEEN 2 AND 4) DEFAULT 2,
    current_lead_suit VARCHAR(10) CHECK (current_lead_suit IN ('Clubs', 'Diamonds', 'Hearts', 'Spades', NULL)) DEFAULT NULL,
    round_number INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    win_points INTEGER DEFAULT 20,
    include_sixes BOOLEAN DEFAULT true, -- Whether to include 6s in the game
    include_aces BOOLEAN DEFAULT false, -- Whether to include Aces in the game
    started_at TIMESTAMP WITH TIME ZONE,
    ended_at TIMESTAMP WITH TIME ZONE,
    current_turn_user_id INTEGER REFERENCES users(id),
    turn_started_at TIMESTAMP WITH TIME ZONE,
    turn_timeout_seconds INTEGER DEFAULT 30,
    forfeited_by INTEGER REFERENCES users(id),
    UNIQUE (code)
);

-- CREATE TABLE challenges (
--     id SERIAL PRIMARY KEY,
--     challenger_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
--     challengee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
--     status VARCHAR(20) CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'completed')) DEFAULT 'pending',
--     created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
--     expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
--     UNIQUE(challenger_id, challengee_id) -- Prevent duplicate challenges between the same users
-- );  

CREATE TABLE challenges (
    id SERIAL PRIMARY KEY,
    creator_id INTEGER NOT NULL REFERENCES users(id),
    opponent_id INTEGER REFERENCES users(id),
    game_id INTEGER REFERENCES games(id),
    stake NUMERIC(12,2) NOT NULL,
    type VARCHAR(10) CHECK (status IN ('friendly','cash')) DEFAULT 'friendly',
    challenge_mode VARCHAR(20) CHECK (status IN ('direct','private','open')),
    platform_fee NUMERIC(12,2) DEFAULT 0,
    winner_payout NUMERIC(12,2),
    winner_id INTEGER REFERENCES users(id),
    status VARCHAR(30) CHECK (status IN ('waiting', 'accepted','in_progress','completed','cancelled','expired')) DEFAULT 'waiting',
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE TABLE friends (
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  friend_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(20) CHECK (status IN ('pending', 'accepted', 'blocked')) DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT NOW(),
  PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE friendships (
    id BIGSERIAL PRIMARY KEY,

    requester_id BIGINT NOT NULL,
    addressee_id BIGINT NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'pending',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    responded_at TIMESTAMPTZ,

    CONSTRAINT friendships_requester_fk
        FOREIGN KEY (requester_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT friendships_addressee_fk
        FOREIGN KEY (addressee_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT friendships_status_check
        CHECK (
            status IN (
                'pending',
                'accepted',
                'declined',
                'cancelled'
            )
        ),

    CONSTRAINT friendships_different_users
        CHECK (requester_id <> addressee_id)
);


CREATE UNIQUE INDEX friendships_unique_pair
ON friendships (
    LEAST(requester_id, addressee_id),
    GREATEST(requester_id, addressee_id)
);


CREATE INDEX friendships_addressee_status_idx
ON friendships (addressee_id, status);


CREATE INDEX friendships_requester_status_idx
ON friendships (requester_id, status);


CREATE INDEX friendships_requester_idx
ON friendships (requester_id);


CREATE INDEX friendships_addressee_idx
ON friendships (addressee_id);


CREATE OR REPLACE FUNCTION update_friendships_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;


CREATE TRIGGER friendships_updated_at
BEFORE UPDATE ON friendships
FOR EACH ROW
EXECUTE FUNCTION update_friendships_updated_at();

CREATE TABLE notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- User receiving the notification
  type VARCHAR(50) CHECK (type IN ('friend', 'achievement', 'challenge', 'reward', 'tournament', 'system', 'game')) NOT NULL,
  message TEXT NOT NULL, -- The notification content
  title VARCHAR(100) NOT NULL,
  is_read BOOLEAN DEFAULT FALSE, -- Whether the user has seen it
    -- The user who caused the notification
    -- e.g. Kwame when Kwame sends you a friend request
  actor_id INTEGER DEFAULT NULL REFERENCES users(id) ON DELETE SET NULL,
    -- ID of the related object
    -- e.g. friendship.id, challenge.id, tournament.id, game.id
  reference_id INTEGER DEFAULT NULL,
  
      -- Exact time it was read
  read_at TIMESTAMP DEFAULT NULL,

  action TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);


CREATE TABLE global_chat_messages (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- Sender of the message
  message TEXT NOT NULL, -- Message content
  created_at TIMESTAMP DEFAULT NOW() -- Time message was sent
);

CREATE TABLE game_chat_messages (
  id SERIAL PRIMARY KEY,
  game_id INTEGER REFERENCES games(id) ON DELETE CASCADE, -- Game room ID
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- Sender ID
  message TEXT NOT NULL, -- Message content
  created_at TIMESTAMP DEFAULT NOW() -- Timestamp
);

CREATE TABLE tournament_chat_messages (
  id SERIAL PRIMARY KEY,
  tournament_id INTEGER REFERENCES tournaments(id) ON DELETE CASCADE, -- Tournament ID
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- Sender ID
  username VARCHAR(50) NOT NULL, -- Sender's username for easy display
  message TEXT NOT NULL, -- Message content
  created_at TIMESTAMP DEFAULT NOW() -- Timestamp
);

CREATE TABLE friend_chat_messages (
  id SERIAL PRIMARY KEY,
  sender_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- Sender ID
  receiver_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- Receiver ID
  message TEXT NOT NULL, -- Message content
  is_read BOOLEAN DEFAULT FALSE, -- Whether the receiver has read it
  created_at TIMESTAMP DEFAULT NOW() -- Timestamp
);

CREATE TABLE spectator_chat_messages (
  id SERIAL PRIMARY KEY,
  game_id INTEGER REFERENCES games(id) ON DELETE CASCADE, -- Game room ID
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- Sender ID
  username VARCHAR(50) NOT NULL, -- Sender's username for easy display
  message TEXT NOT NULL, -- Message content
  created_at TIMESTAMP DEFAULT NOW() -- Timestamp
);


CREATE TABLE private_chat_messages (
  id SERIAL PRIMARY KEY,
  sender_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  receiver_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);


CREATE TABLE cards (
    card_id SERIAL PRIMARY KEY,
    suit VARCHAR(10) CHECK (suit IN ('Clubs', 'Diamonds', 'Hearts', 'Spades')) NOT NULL,
    rank VARCHAR(10) CHECK (rank IN ('6', '7', '8', '9', '10', 'Jack', 'Queen', 'King')) NOT NULL,
    image_url VARCHAR(255) NOT NULL,
    value INTEGER NOT NULL -- For sorting/comparison (6=1, 7=2, ..., King=8)
);

-- Add to your existing schema
CREATE TABLE matchmaking_queue (
    queue_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    rating INTEGER DEFAULT 1000,
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id) -- Prevent duplicate queue entries
);

-- Game Players Table
CREATE TABLE game_players (
    id SERIAL PRIMARY KEY,
    game_id INTEGER NOT NULL REFERENCES games(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    score INTEGER DEFAULT 0,
    position INTEGER NOT NULL, -- 1 for player1, 2 for player2, etc.
    is_dealer BOOLEAN DEFAULT FALSE, -- Indicates if this player is the dealer
    status VARCHAR(20) CHECK (status IN ('active', 'left')) DEFAULT 'active',  --
);

--Game Cards Table
CREATE TABLE game_cards (
    id SERIAL PRIMARY KEY,
    game_id INTEGER NOT NULL REFERENCES games(id),
    card_id INTEGER NOT NULL REFERENCES cards(card_id),
    player_id INTEGER NOT NULL REFERENCES game_players(id),
    status VARCHAR(20) CHECK (status IN ('in_hand', 'played', 'in_deck', 'in_drawpile')) DEFAULT 'in_deck', ---
    trick_number INTEGER, ---
    hand_position INTEGER, -- Position in the player's hand (1, 2, 3, etc.)
);

-- CREATE TABLE tricks (
--     id SERIAL PRIMARY KEY,
--     game_id INTEGER NOT NULL REFERENCES games(id),
--     round_number INTEGER NOT NULL,
--     lead_suit VARCHAR(10) NOT NULL CHECK (
--         lead_suit IN ('Clubs', 'Diamonds', 'Hearts', 'Spades')
--     ),
--     winning_card_id INTEGER REFERENCES cards(card_id),
--     winning_player_id INTEGER REFERENCES game_players(id)
-- );

CREATE TABLE tournaments (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    start_date TIMESTAMP WITH TIME ZONE NOT NULL,
    registration_closing_date TIMESTAMP WITH TIME ZONE NOT NULL,
    is_current BOOLEAN DEFAULT false,
    registration_fee NUMERIC(10,2) DEFAULT '0.00'
    registered_participants INTEGER DEFAULT 0,
    max_participants INTEGER DEFAULT 64,
    end_date TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(20) CHECK (status IN ('upcoming', 'ongoing', 'completed', 'cancelled')) DEFAULT 'upcoming',
    format VARCHAR(50) NOT NULL, -- e.g., 'single_elimination', 'round_robin'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    winner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    prize INTEGER DEFAULT 0
);

CREATE TABLE tournament_participants (
    id SERIAL PRIMARY KEY,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    score INTEGER DEFAULT 0;
    losses INTEGER DEFAULT 0;
    buchholz_score INTEGER DEFAULT 0;
    sonneborn_berger_score INTEGER DEFAULT 0;
    has_received_bye BOOLEAN DEFAULT FALSE;
    registration_date TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) CHECK (status IN ('registered', 'eliminated', 'winner')) DEFAULT 'registered',
    UNIQUE(tournament_id, user_id) -- Prevent duplicate registrations
);

CREATE TABLE tournament_matches (
    id SERIAL PRIMARY KEY,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    round_id INTEGER NOT NULL REFERENCES tournament_rounds(id) ON DELETE CASCADE,
    player1_id INTEGER NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    player2_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status VARCHAR(20) CHECK (status IN ('pending', 'in_progress', 'completed', 'forfeited')) DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    winner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    match_order INTEGER NOT NULL, -- position in bracket
    UNIQUE(tournament_id, game_id) -- Prevent duplicate game entries in a tournament
);

CREATE TABLE tournament_rounds (
    id SERIAL PRIMARY KEY,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    round_number INTEGER NOT NULL,
    status VARCHAR(20)
      CHECK (status IN ('pending', 'ongoing', 'completed'))
      DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tournament_id, round_number)
);

CREATE TABLE wallets (
     id SERIAL PRIMARY KEY,
     user_id INTEGER UNIQUE references users(id) ON DELETE CASCADE,
     balance NUMERIC(12, 2) DEFAULT 0.00,
     locked_balance NUMERIC(12, 2) DEFAULT 0.00,
     currency VARCHAR(3) DEFAULT 'GHS',
     updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);  

CREATE TABLE wallet_transactions(
    id SERIAL INTEGER PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    type VARCHAR(20) CHECK (type IN ('tournament_prize', 'withdrawal', 'refund')),
    amount  NUMERIC(12, 2) NOT NULL,
    reference VARCHAR(100),
    status VARCHAR(20) CHECK (status IN ('pending', 'completed', 'failed')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE wallet_transactions (
    id SERIAL PRIMARY KEY,

    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,

    type VARCHAR(30) NOT NULL CHECK (
        type IN (
            'deposit',
            'withdrawal',
            'challenge_lock',--
            'challenge_unlock',--
            'challenge_win',--
            'challenge_refund',--
            'tournament_entry',
            'tournament_prize'
        )
    ),---

    amount NUMERIC(12,2) NOT NULL CHECK(amount > 0),--

    challenge_id INTEGER, --
    tournament_id INTEGER,  --
    game_id INTEGER,   --

    reference VARCHAR(100),

    status VARCHAR(20) DEFAULT 'completed',

    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE challenge_settlements(

    challenge_id INTEGER PRIMARY KEY,

    settled_at TIMESTAMPTZ,

    worker_id TEXT,

    transaction_reference TEXT
);


CREATE TABLE payout_methods (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    type VARCHAR(20) CHECK (type IN ('mobile_money', 'bank_transfer')) NOT NULL,

    provider VARCHAR(20) NOT NULL, -- MTN, VODAFONE, AIRTELTIGO

    account_number VARCHAR(50) NOT NULL,
    account_name VARCHAR(100) NOT NULL,

    recipient_code VARCHAR(100) NOT NULL, -- From Paystack

    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,

    UNIQUE(user_id)
);

CREATE TABLE tournament_rules (
    id SERIAL PRIMARY KEY,
    tournament_id NOT NULL INTEGER REFERENCES tournaments(id) ON DELETE CASCADE,
    title VARCHAR(20) NOT NULL,
    message TEXT NOT NULL
);

CREATE TABLE rating_changes (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    --match_id INTEGER NOT NULL REFERENCES tournament_matches(id) ON DELETE CASCADE,
    rating_change INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE ratings_history (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  tournament_id INTEGER REFERENCES tournaments(id) ON DELETE SET NULL,
  rating_before INTEGER NOT NULL,
  rating_change INTEGER NOT NULL,
  rating_after INTEGER NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
  UNIQUE(user_id, tournament_id) -- Prevent duplicate entries for the same user and tournament
);

CREATE TABLE notification_devices (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_token VARCHAR(255) NOT NULL,
    platform VARCHAR(20) CHECK (platform IN ('ios', 'android')) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    last_used_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, device_token) -- Prevent duplicate device entries for the same user
);

CREATE TABLE user_fcm_tokens (
    id SERIAL PRIMARY KEY,

    user_id INTEGER NOT NULL
        REFERENCES users(id)
        ON DELETE CASCADE,

    installation_id UUID NOT NULL,
    token TEXT NOT NULL UNIQUE,

    platform VARCHAR(30),
    browser VARCHAR(50),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    last_used_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),

    UNIQUE (user_id, installation_id)
);

CREATE TABLE achievements (
    id SERIAL PRIMARY KEY,

    code VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT NOT NULL,

    category VARCHAR(50) NOT NULL,
    
    points INTEGER NOT NULL DEFAULT 0,

    target_value INTEGER DEFAULT 0,

    type VARCHAR(20) NOT NULL,

    icon VARCHAR(100),
    
    rarity VARCHAR(20) NOT NULL DEFAULT 'common',

    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    repeatable BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT achievements_points_check
        CHECK (points >= 0),

    CONSTRAINT achievements_rarity_check
        CHECK (
            rarity IN (
                'common',
                'uncommon',
                'rare',
                'epic',
                'legendary'
            )
        )

    CONSTRAINT achievements_type_check
        CHECK (
            type IN (
                'counter',
                'threshold',
                'event',
                'streak',
                'record'
            )
        )
)

/*

Achievement category

skill
winning
streak
tournament
progression
games
social
special
seasonal

Achievment category

counter
threshold
event
streak
record

Achievement Icon
sword
broom
flame
trophy
crown
shield
star



*/


CREATE TABLE user_achievements (
    id SERIAL PRIMARY KEY,

    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_id INTEGER NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,

    unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    progress INTEGER NOT NULL DEFAULT 0,

    current_value INTEGER NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE(user_id, achievement_id)
);

CREATE TABLE achievement_unlocks (
    id SERIAL PRIMARY KEY,

    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_id INTEGER NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,

    unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    source_type VARCHAR(50),
    source_id INTEGER
);

CREATE TABLE rivals (
    id BIGSERIAL PRIMARY KEY,

    player_1_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    player_2_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    player_1_wins INT NOT NULL DEFAULT 0,
    player_2_wins INT NOT NULL DEFAULT 0,

    total_matches INT NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_match_at TIMESTAMPTZ NOT NULL,

    CHECK (player_1_id < player_2_id),
    CHECK (player_1_id <> player_2_id),

    UNIQUE (player_1_id, player_2_id)
);