# The model behind "Closest to you first"

[potion-base-4M](https://huggingface.co/minishlab/potion-base-4M) by Minish (Model2Vec), by Stephan Tulkens and Thomas van Dongen, under the MIT license. It was made from [bge-base-en-v1.5](https://huggingface.co/BAAI/bge-base-en-v1.5) by BAAI, also MIT.

- `words.json`: the 29,528 word pieces, in order, and the length of a vector (128).
- `vectors.bin`: one 32-bit scale for each row, then the rows as 8-bit whole numbers. The original has 32-bit numbers and is 15 MB. On 6,004 real job titles the result here is the same as the original's to at least 0.9999 (cosine), and the word pieces are the same as those of the original tokenizer.

Nothing here is code. `web/semantic/embed.js` reads it.
