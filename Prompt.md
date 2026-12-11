# George's Block Game

Use three.js to create a web based block game.

The play field is a grid of 8x8 squares.

The game uses a library of shates:
1. 3x3
2. 2x2
3. L shape 3x1
4. 4.x1
5. 5x1
6. 3x2
7. 1x1 diagonal
8. 6x1

1. The game starts with a blank payfield and then right before start it is pre-seeded with a random selection of the shapes from the library.
2. The user is presented with 3 random shapes from the library at the bottom of the playfield outside the 8x8 grid
3. The player can choose one at a time of the shapes and drag it into the playfield
4. to successfully drop the shape it can't overlap with any that already exist on the playfield
5. the three shapes on the bottom are refilled only after the player has placed all three shapes on the playfield
6. if a row or column of 8 is filled after a successful drop, that row expodes and those squares are cleared.

Points:
  1. Each block that is successfully placed is worth 3 points
  2. each row or column is worth 20 points

Game Over:
  The game is over when the player cannot place any of the the shapes

Other:
  1. The user should be able to enter their name as a high score
  2. High scores are persisted in local storage, no server or api.
