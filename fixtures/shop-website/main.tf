module "network" {
  source = "./modules/network"
  name   = local.name
  cidr   = "10.0.0.0/16"
  zones  = var.zones
}

resource "aws_security_group" "lb" {
  name   = "${local.name}-lb"
  vpc_id = module.network.vpc_id

  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_security_group" "web" {
  name   = "${local.name}-web"
  vpc_id = module.network.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "web_from_lb" {
  security_group_id            = aws_security_group.web.id
  referenced_security_group_id = aws_security_group.lb.id
  from_port                    = 3000
  to_port                      = 3000
  ip_protocol                  = "tcp"
}

resource "aws_security_group" "db" {
  name   = "${local.name}-db"
  vpc_id = module.network.vpc_id

  dynamic "ingress" {
    for_each = [aws_security_group.web.id]
    content {
      from_port       = 5432
      to_port         = 5432
      protocol        = "tcp"
      security_groups = [ingress.value]
    }
  }
}

resource "aws_lb" "main" {
  name               = local.name
  load_balancer_type = "application"
  subnets            = module.network.public_subnet_ids
  security_groups    = [aws_security_group.lb.id]
}

resource "aws_lb_target_group" "web" {
  name     = "${local.name}-web"
  port     = 3000
  protocol = "HTTP"
  vpc_id   = module.network.vpc_id
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web.arn
  }
}

resource "aws_instance" "web" {
  count                  = var.web_servers
  ami                    = var.ami
  instance_type          = "t3.small"
  subnet_id              = module.network.private_subnet_ids[count.index % length(var.zones)]
  vpc_security_group_ids = [aws_security_group.web.id]
  user_data              = "DB_PASSWORD=${var.db_password}"
  tags                   = { Name = "Web server ${count.index + 1}" }
}

resource "aws_lb_target_group_attachment" "web" {
  count            = var.web_servers
  target_group_arn = aws_lb_target_group.web.arn
  target_id        = aws_instance.web[count.index].id
}

resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = module.network.data_subnet_ids
}

resource "aws_db_instance" "main" {
  identifier             = local.name
  engine                 = "postgres"
  engine_version         = "17"
  instance_class         = "db.t4g.small"
  allocated_storage      = 20
  multi_az               = var.standby
  storage_encrypted      = true
  username               = "shop"
  password               = var.db_password
  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  skip_final_snapshot    = false
}

resource "aws_s3_bucket" "images" {
  bucket = "${local.name}-images"
}

resource "aws_route53_zone" "main" {
  name = "${local.name}.example"
}

resource "aws_route53_record" "www" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "www"
  type    = "A"

  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = true
  }
}
