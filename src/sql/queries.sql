-- :name getUser :get
select * from users where id = $id

-- :name findUserByEmail :get
select * from users where email = $email

-- :name upsertUser :get
insert into users (id, email)
values ($id, $email)
on conflict(id) do update set
  email = excluded.email,
  updated_at = datetime('now')
returning *

-- :name setPreferredName :run
update users
set preferred_name = $preferred_name,
    updated_at = datetime('now')
where id = $id

-- :name setAdmin :changes
update users
set is_admin = $is_admin,
    updated_at = datetime('now')
where id = $id

-- :name insertPhoto :get
insert into photos (user_id, filename, dimensions)
values ($user_id, $filename, $dimensions)
returning *

-- :name getPhoto :get
select * from photos where id = $id

-- :name deletePhoto :changes
delete from photos where id = $id

-- :name listPhotosByUser :all
select * from photos where user_id = $user_id order by taken_at desc

-- :name listAllUsersWithPhotoCounts :all
select u.*, count(p.id) as photo_count
from users u
left join photos p on p.user_id = u.id
group by u.id
order by u.created_at desc

-- :name listAllPhotos :all
select p.*, u.email, u.preferred_name
from photos p
join users u on u.id = p.user_id
order by p.taken_at desc
